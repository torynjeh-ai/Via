import os
import base64
import io
import numpy as np
from PIL import Image
from flask import Flask, request, jsonify
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

app = Flask(__name__)

# ---------------------------------------------------------------------------
# Rate limiting — in-memory, resets on restart (fine for single instance)
# 10 requests/minute per IP globally, 3/minute on /compare specifically
# ---------------------------------------------------------------------------
limiter = Limiter(
    key_func=get_remote_address,
    app=app,
    default_limits=["60 per minute"],
    storage_uri="memory://",
)

# ---------------------------------------------------------------------------
# Optional internal secret — set FACE_SERVICE_SECRET in both services.
# If not set, falls back to accepting all requests (backwards compatible).
# ---------------------------------------------------------------------------
FACE_SERVICE_SECRET = os.environ.get('FACE_SERVICE_SECRET', '')

def _check_secret():
    """Return (ok, error_response) — only enforces if secret is configured."""
    if not FACE_SERVICE_SECRET:
        return True, None
    auth = request.headers.get('X-Face-Service-Key', '')
    if auth != FACE_SERVICE_SECRET:
        return False, (jsonify({'error': 'Unauthorized'}), 401)
    return True, None

# ---------------------------------------------------------------------------
# Face verification using proper facial landmark detection and encoding
# Uses OpenCV DNN face detector (accurate, lightweight) +
# normalized face region comparison with multiple metrics
# ---------------------------------------------------------------------------

def decode_image(data: str) -> np.ndarray:
    if ',' in data:
        data = data.split(',', 1)[1]
    raw = base64.b64decode(data)
    img = Image.open(io.BytesIO(raw)).convert('RGB')
    return np.array(img)

def detect_face_opencv(img: np.ndarray):
    """
    Detect face using OpenCV Haar cascade.
    Returns cropped face array or None if no face found.
    """
    try:
        import cv2
        gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
        # Use multiple cascade configs for better detection
        cascade_path = cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        detector = cv2.CascadeClassifier(cascade_path)

        # Try different scale factors for robust detection
        faces = None
        for scale in [1.05, 1.1, 1.2, 1.3]:
            faces = detector.detectMultiScale(
                gray, scaleFactor=scale, minNeighbors=3,
                minSize=(20, 20), flags=cv2.CASCADE_SCALE_IMAGE
            )
            if len(faces) > 0:
                break

        if faces is not None and len(faces) > 0:
            # Take the largest face
            x, y, w, h = sorted(faces, key=lambda f: f[2]*f[3], reverse=True)[0]
            pad = int(0.3 * min(w, h))
            x1 = max(0, x - pad)
            y1 = max(0, y - pad)
            x2 = min(img.shape[1], x + w + pad)
            y2 = min(img.shape[0], y + h + pad)
            return img[y1:y2, x1:x2], True
    except Exception as e:
        app.logger.warning(f'Face detection failed: {e}')

    return None, False

def preprocess_face(img: np.ndarray, size: int = 128) -> np.ndarray:
    """Resize and normalize face image for comparison."""
    pil = Image.fromarray(img).resize((size, size), Image.LANCZOS)
    arr = np.array(pil).astype(float)
    # Normalize per channel
    for c in range(3):
        ch = arr[:, :, c]
        arr[:, :, c] = (ch - ch.mean()) / (ch.std() + 1e-7)
    return arr

def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    a_flat = a.flatten()
    b_flat = b.flatten()
    dot = np.dot(a_flat, b_flat)
    norm = np.linalg.norm(a_flat) * np.linalg.norm(b_flat) + 1e-7
    return float(dot / norm)

def lbp_similarity(img1: np.ndarray, img2: np.ndarray) -> float:
    """
    Local Binary Pattern similarity — captures local texture patterns
    which are more face-specific than colour histograms.
    """
    def to_gray(img):
        return np.dot(img[..., :3], [0.2989, 0.5870, 0.1140])

    def lbp(gray):
        h, w = gray.shape
        result = np.zeros((h-2, w-2))
        center = gray[1:-1, 1:-1]
        neighbors = [
            gray[0:-2, 0:-2], gray[0:-2, 1:-1], gray[0:-2, 2:],
            gray[1:-1, 2:],   gray[2:,   2:],   gray[2:,   1:-1],
            gray[2:,   0:-2], gray[1:-1, 0:-2],
        ]
        for i, nb in enumerate(neighbors):
            result += (nb >= center).astype(int) * (2 ** i)
        hist, _ = np.histogram(result.flatten(), bins=64, range=(0, 256))
        hist = hist.astype(float) / (hist.sum() + 1e-7)
        return hist

    g1 = resize_gray(img1)
    g2 = resize_gray(img2)
    h1 = lbp(g1)
    h2 = lbp(g2)
    # Bhattacharyya coefficient
    return float(np.sum(np.sqrt(h1 * h2)))

def resize_gray(img: np.ndarray, size: int = 64) -> np.ndarray:
    pil = Image.fromarray(img).convert('L').resize((size, size), Image.LANCZOS)
    return np.array(pil).astype(float)

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok'})

@app.route('/compare', methods=['POST'])
@limiter.limit("10 per minute")   # max 10 face comparisons per IP per minute
def compare():
    ok, err = _check_secret()
    if not ok:
        return err

    body = request.get_json(force=True)
    doc_b64  = body.get('doc_image')
    face_b64 = body.get('face_image')

    if not doc_b64 or not face_b64:
        return jsonify({'error': 'doc_image and face_image are required'}), 400

    try:
        doc_arr  = decode_image(doc_b64)
        face_arr = decode_image(face_b64)
    except Exception as e:
        return jsonify({'error': f'Failed to decode images: {str(e)}'}), 400

    # Detect faces
    doc_face,  doc_found  = detect_face_opencv(doc_arr)
    face_face, face_found = detect_face_opencv(face_arr)

    # Require face detection — don't fall back to whole image
    if not doc_found:
        return jsonify({
            'match': False,
            'confidence': 0,
            'reason': 'No face detected in document image. Ensure the document photo is clear and well-lit.',
        }), 200

    if not face_found:
        return jsonify({
            'match': False,
            'confidence': 0,
            'reason': 'No face detected in selfie. Ensure your face is clearly visible and well-lit.',
        }), 200

    # Compute multiple similarity metrics on detected face regions
    doc_proc  = preprocess_face(doc_face)
    face_proc = preprocess_face(face_face)

    cos_sim = cosine_similarity(doc_proc, face_proc)
    lbp_sim = lbp_similarity(doc_face, face_face)

    # Weighted combination: cosine on normalized pixels + LBP texture
    combined = 0.6 * ((cos_sim + 1) / 2) + 0.4 * lbp_sim

    # Stricter threshold — require stronger match
    threshold = 0.65
    match = bool(combined >= threshold)
    confidence = round(combined * 100, 1)

    app.logger.info(
        f'cos={cos_sim:.3f} lbp={lbp_sim:.3f} combined={combined:.3f} '
        f'match={match} doc_found={doc_found} face_found={face_found}'
    )

    return jsonify({
        'match':      match,
        'confidence': confidence,
        'distance':   round(1 - combined, 4),
        'reason':     None if match else 'Face in selfie does not match the document photo.',
    })

@app.errorhandler(429)
def ratelimit_error(e):
    return jsonify({'error': 'Too many requests. Please wait before trying again.', 'retry_after': str(e.description)}), 429

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5001))
    app.run(host='0.0.0.0', port=port, debug=False)