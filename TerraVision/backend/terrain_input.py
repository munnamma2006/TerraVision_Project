
import numpy as np
from PIL import Image


def load_heightmap(image_file):
    image = Image.open(image_file).convert("L")
    image.thumbnail((128, 128), Image.Resampling.LANCZOS)
    elevation = np.asarray(image, dtype=np.float32) / 255.0
    return analyze_terrain(elevation, data_type="image-derived-relative")


def analyze_terrain(elevation, data_type="synthetic"):
    elevation = np.asarray(elevation, dtype=np.float32)
    if elevation.ndim != 2 or elevation.shape[0] < 2 or elevation.shape[1] < 2:
        raise ValueError("Terrain must be a two-dimensional grid of at least 2x2")

    height, width = elevation.shape
    dy, dx = np.gradient(elevation)
    slope = np.sqrt(dx**2 + dy**2)
    slope_percent = slope * 100.0

    pad = np.pad(elevation, 1, mode="reflect")
    roughness = np.empty_like(elevation)
    for row in range(height):
        for col in range(width):
            window = pad[row:row + 3, col:col + 3]
            roughness[row, col] = float(np.std(window))

    obstacle_threshold = float(np.percentile(roughness, 92))
    obstacles = (roughness >= obstacle_threshold) & (elevation >= np.percentile(elevation, 70))
    movement_cost = 1.0 + slope * 20.0 + obstacles.astype(np.float32) * 8.0

    steep_threshold = 15.0
    steep_mask = slope_percent >= steep_threshold

    normalized = (elevation - elevation.min()) / (float(elevation.max() - elevation.min()) or 1.0)
    contour_levels = [
        float(round(v, 3))
        for v in np.linspace(normalized.min(), normalized.max(), 7)
    ]

    elevation_min = float(elevation.min())
    elevation_max = float(elevation.max())
    elevation_mean = float(elevation.mean())

    return {
        "width": width,
        "height": height,
        "elevation": elevation.tolist(),
        "slope": slope.tolist(),
        "slope_percent": slope_percent.tolist(),
        "movement_cost": movement_cost.tolist(),
        "roughness": roughness.tolist(),
        "obstacles": obstacles.tolist(),
        "contour_levels": contour_levels,
        "statistics": {
            "minimum": elevation_min,
            "maximum": elevation_max,
            "mean": elevation_mean,
            "variation": float(elevation_max - elevation_min),
            "steep_region_percent": float(np.mean(steep_mask) * 100.0),
            "obstacle_count": int(np.count_nonzero(obstacles)),
            "mean_slope_percent": float(np.mean(slope_percent)),
            "max_slope_percent": float(np.max(slope_percent)),
            "mean_roughness": float(np.mean(roughness)),
            "elevation_variation": float(elevation_max - elevation_min),
        },
        "data_type": data_type,
        "elevation_unit": "relative units" if data_type != "synthetic" else "normalized",
        "elevation_unit_label": "Relative terrain units (not real-world elevation)",
        "resolution": {"columns": width, "rows": height},
    }
