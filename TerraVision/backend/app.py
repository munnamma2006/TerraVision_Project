
from flask import Flask, jsonify, request
from flask_cors import CORS
from pathlib import Path
import numpy as np
from PIL import Image

from terrain_input import load_heightmap, analyze_terrain
from terrain_analytics import assess_suitability, find_routes
from building_terrain import process_building_heightmap
from building_analytics import assess_building_suitability

app = Flask(__name__)
CORS(app)

# Locate the generated heightmap in the project root
PROJECT_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_HEIGHTMAP = PROJECT_ROOT / "rugged_heightmap_v2.png"
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
ALLOWED_TYPES = {"image/png", "image/jpeg"}


@app.route("/")
def home():
    return jsonify({
        "message": "TerraVision Backend is running!",
        "status": "success"
    })


@app.route("/health")
def health():
    return jsonify({
        "project": "TerraVision",
        "backend": "Flask",
        "status": "healthy"
    })


# Load default rugged terrain automatically
@app.route("/api/terrain")
def get_terrain():

    try:
        if not DEFAULT_HEIGHTMAP.exists():
            return jsonify({
                "status": "error",
                "message": "Default rugged heightmap not found"
            }), 404

        with Image.open(DEFAULT_HEIGHTMAP) as image:
            elevation = np.asarray(image.convert("L"), dtype=np.float32) / 255.0
            elevation = np.asarray(
                Image.fromarray((elevation * 255).astype(np.uint8)).resize((128, 128), Image.Resampling.LANCZOS),
                dtype=np.float32
            ) / 255.0
        terrain_data = analyze_terrain(elevation, data_type="synthetic")

        return jsonify({
            "status": "success",
            "message": "Default terrain loaded successfully",
            **terrain_data
        })

    except Exception as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500


# Process user-uploaded terrain images
@app.route("/api/terrain/upload", methods=["POST"])
def upload_terrain():

    if "file" not in request.files:
        return jsonify({
            "status": "error",
            "message": "No image file uploaded"
        }), 400

    image_file = request.files["file"]

    if image_file.filename == "":
        return jsonify({
            "status": "error",
            "message": "No file selected"
        }), 400

    if image_file.mimetype not in ALLOWED_TYPES:
        return jsonify({
            "status": "error",
            "message": "Unsupported file type. Upload a PNG or JPEG image."
        }), 400

    image_file.stream.seek(0, 2)
    file_size = image_file.stream.tell()
    image_file.stream.seek(0)
    if file_size > MAX_UPLOAD_BYTES:
        return jsonify({
            "status": "error",
            "message": "File exceeds the 10 MB upload limit."
        }), 400

    try:
        terrain_data = load_heightmap(image_file)

        return jsonify({
            "status": "success",
            "message": "Uploaded terrain processed successfully",
            **terrain_data
        })

    except Exception as error:
        return jsonify({
            "status": "error",
            "message": str(error)
        }), 400


@app.route("/api/building/terrain/upload", methods=["POST"])
def upload_building_terrain():
    if "file" not in request.files:
        return jsonify({"status": "error", "message": "No image file uploaded"}), 400

    image_file = request.files["file"]
    if image_file.filename == "":
        return jsonify({"status": "error", "message": "No file selected"}), 400
    if image_file.mimetype not in ALLOWED_TYPES:
        return jsonify({
            "status": "error",
            "message": "Unsupported file type. Upload a PNG or JPEG image."
        }), 400

    image_file.stream.seek(0, 2)
    file_size = image_file.stream.tell()
    image_file.stream.seek(0)
    if file_size == 0:
        return jsonify({"status": "error", "message": "The uploaded file is empty."}), 400
    if file_size > MAX_UPLOAD_BYTES:
        return jsonify({"status": "error", "message": "File exceeds the 10 MB upload limit."}), 400

    try:
        terrain_data = process_building_heightmap(image_file.stream)
        return jsonify({
            "status": "success",
            "message": "Building terrain processed successfully",
            **terrain_data
        })
    except (OSError, ValueError) as error:
        return jsonify({"status": "error", "message": str(error)}), 400


@app.route("/api/building/analysis", methods=["POST"])
def building_analysis():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"status": "error", "message": "A JSON analysis payload is required."}), 400

    terrain = payload.get("terrain")
    if not isinstance(terrain, dict) or "elevation" not in terrain:
        return jsonify({
            "status": "error",
            "message": "A processed terrain payload is required."
        }), 400
    try:
        result = assess_building_suitability(terrain, payload.get("design", {}))
        return jsonify({
            "status": "success",
            "terrain_data_type": terrain.get("data_type", "unknown"),
            **result,
        })
    except (TypeError, ValueError) as error:
        return jsonify({"status": "error", "message": str(error)}), 400


@app.route("/api/suitability", methods=["POST"])
def suitability():
    payload = request.get_json(silent=True) or {}
    terrain = payload.get("terrain")
    if not isinstance(terrain, dict) or "elevation" not in terrain:
        return jsonify({
            "status": "error",
            "message": "A processed terrain payload is required."
        }), 400
    try:
        result = assess_suitability(terrain, payload.get("environment", {}) or {})
        return jsonify({
            "status": "success",
            "terrain_data_type": terrain.get("data_type", "unknown"),
            **result,
        })
    except (TypeError, ValueError) as error:
        return jsonify({"status": "error", "message": str(error)}), 400


@app.route("/api/routes", methods=["POST"])
def routes():
    payload = request.get_json(silent=True) or {}
    terrain = payload.get("terrain")
    if not isinstance(terrain, dict) or "elevation" not in terrain:
        return jsonify({
            "status": "error",
            "message": "A processed terrain payload is required."
        }), 400
    try:
        alternatives = find_routes(terrain)
        recommended = min(
            (route for route in alternatives if route["relative_cost"] is not None),
            key=lambda route: route["relative_cost"],
            default=None,
        )
        recommendation = None if recommended is None else {
            "kind": recommended["kind"],
            "reason": (
                "Recommended by the preliminary relative-cost comparison, which balances grid distance "
                "with derived slope difficulty and obstacle exposure."
            ),
        }
        return jsonify({
            "status": "success",
            "alternatives": alternatives,
            "recommendation": recommendation,
            "earthwork_assumptions": (
                "Relative cut/fill indices compare terrain elevations with a straight linear profile "
                "between route endpoints and assume equal plan-area per grid cell. No surveyed scale, "
                "road cross-section, drainage design, or physical earthwork volume is available."
            ),
            "drainage_note": (
                "Drainage capacity, rainfall, and flood exposure cannot be established from the grayscale "
                "heightmap alone; hydrological and field investigation is required."
            ),
            "disclaimer": "Relative route comparison only; not a real-world construction estimate.",
        })
    except (TypeError, ValueError) as error:
        return jsonify({"status": "error", "message": str(error)}), 400


if __name__ == "__main__":
    app.run(debug=True, port=5000)
