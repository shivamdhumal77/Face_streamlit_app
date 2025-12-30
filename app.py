import os
import pickle
import zipfile
from io import BytesIO
from typing import Any

import numpy as np
from deepface import DeepFace
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

PHOTOS_DIR = "photos"
DB_FILE = "embeddings/face_db.pkl"
SIMILARITY_THRESHOLD = 0.40

app = FastAPI(title="Face Search API")

_cors_origins = os.getenv("CORS_ORIGINS", "*").strip()
allow_origins = ["*"] if _cors_origins == "*" else [o.strip() for o in _cors_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"] ,
    allow_headers=["*"] ,
)


def _load_database() -> list[dict[str, Any]]:
    if not os.path.exists(DB_FILE):
        raise FileNotFoundError(
            f"Face database not found at '{DB_FILE}'. Run build_index.py first."
        )
    with open(DB_FILE, "rb") as f:
        return pickle.load(f)


def _cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom == 0.0:
        return 0.0
    return float(np.dot(a, b) / denom)


@app.on_event("startup")
def _startup() -> None:
    app.state.database = _load_database()


@app.get("/")
def root() -> FileResponse:
    return FileResponse(os.path.join("static", "index.html"))


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok"}


class DownloadRequest(BaseModel):
    images: list[str]


@app.post("/api/search")
async def search(file: UploadFile = File(...)) -> dict[str, Any]:
    if file.content_type not in {"image/jpeg", "image/png"}:
        raise HTTPException(status_code=400, detail="Only JPEG/PNG images are supported")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty upload")

    img_np = np.frombuffer(data, dtype=np.uint8)
    try:
        import cv2

        img_np = cv2.imdecode(img_np, cv2.IMREAD_COLOR)
        if img_np is None:
            raise ValueError("Could not decode image")
        img_np = cv2.cvtColor(img_np, cv2.COLOR_BGR2RGB)
    except Exception:
        raise HTTPException(status_code=400, detail="Could not decode image")

    try:
        query_reps = DeepFace.represent(
            img_path=img_np,
            model_name="ArcFace",
            detector_backend="retinaface",
            enforce_detection=True,
        )
    except Exception:
        raise HTTPException(status_code=422, detail="No face detected in uploaded image")

    query_emb = np.array(query_reps[0]["embedding"], dtype="float32")

    matches: list[dict[str, Any]] = []
    for item in app.state.database:
        emb = item["embedding"]
        similarity = _cosine_similarity(query_emb, emb)
        if similarity >= SIMILARITY_THRESHOLD:
            img_name = item["image"]
            matches.append(
                {
                    "image": img_name,
                    "similarity": similarity,
                    "url": f"/photos/{img_name}",
                }
            )

    matches.sort(key=lambda x: x["similarity"], reverse=True)
    unique = {}
    for m in matches:
        unique.setdefault(m["image"], m)

    deduped = list(unique.values())

    return {
        "count": len(deduped),
        "threshold": SIMILARITY_THRESHOLD,
        "matches": deduped,
    }


@app.post("/api/download")
def download(req: DownloadRequest) -> StreamingResponse:
    if not req.images:
        raise HTTPException(status_code=400, detail="No images requested")

    base_dir = os.path.abspath(PHOTOS_DIR)
    buf = BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name in req.images:
            safe_name = os.path.basename(name)
            if not safe_name:
                continue
            abs_path = os.path.abspath(os.path.join(base_dir, safe_name))
            if not abs_path.startswith(base_dir + os.sep):
                continue
            if not os.path.exists(abs_path) or not os.path.isfile(abs_path):
                continue
            zf.write(abs_path, arcname=safe_name)

    buf.seek(0)
    headers = {"Content-Disposition": "attachment; filename=matches.zip"}
    return StreamingResponse(buf, media_type="application/zip", headers=headers)


app.mount("/static", StaticFiles(directory="static"), name="static")
app.mount("/photos", StaticFiles(directory=PHOTOS_DIR), name="photos")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)
