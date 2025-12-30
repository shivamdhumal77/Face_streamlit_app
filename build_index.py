import os
import cv2
import pickle
import numpy as np
from tqdm import tqdm
from deepface import DeepFace

PHOTOS_DIR = "photos"
EMBED_DIR = "embeddings"
DB_FILE = os.path.join(EMBED_DIR, "face_db.pkl")

os.makedirs(EMBED_DIR, exist_ok=True)

database = []

print("🔍 Building face database (ArcFace)...")

for img_name in tqdm(os.listdir(PHOTOS_DIR)):
    img_path = os.path.join(PHOTOS_DIR, img_name)

    try:
        reps = DeepFace.represent(
            img_path=img_path,
            model_name="ArcFace",
            detector_backend="retinaface",
            enforce_detection=False
        )

        for rep in reps:
            database.append({
                "image": img_name,
                "embedding": np.array(rep["embedding"], dtype="float32")
            })

    except Exception as e:
        print(f"❌ Skipped {img_name}: {e}")

with open(DB_FILE, "wb") as f:
    pickle.dump(database, f)

print(f"✅ Indexed {len(database)} faces from dataset")
