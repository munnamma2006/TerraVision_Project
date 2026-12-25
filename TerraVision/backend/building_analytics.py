import numpy as np


def _terrain_grid(terrain, key):
    try:
        grid = np.asarray(terrain[key], dtype=np.float32)
    except (KeyError, TypeError, ValueError) as error:
        raise ValueError(f"Terrain is missing a valid {key} grid.") from error
    if grid.ndim != 2 or min(grid.shape) < 2 or not np.isfinite(grid).all():
        raise ValueError(f"Terrain {key} must be a finite two-dimensional grid.")
    return grid


def _positive_number(value, name):
    if value in (None, ""):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError) as error:
        raise ValueError(f"{name} must be a positive number.") from error
    if not np.isfinite(number) or number <= 0:
        raise ValueError(f"{name} must be a positive number.")
    return number


def assess_building_suitability(terrain, design=None):
    if not isinstance(terrain, dict):
        raise ValueError("A processed terrain payload is required.")
    if design is None:
        design = {}
    if not isinstance(design, dict):
        raise ValueError("Building design inputs must be an object.")

    elevation = _terrain_grid(terrain, "elevation")
    slope = _terrain_grid(terrain, "slope_percent")
    roughness = _terrain_grid(terrain, "roughness")
    if slope.shape != elevation.shape or roughness.shape != elevation.shape:
        raise ValueError("Terrain elevation, slope, and roughness grids must have matching dimensions.")

    building_type = str(design.get("building_type") or "Residential").title()
    if building_type not in {"Residential", "Commercial", "Industrial"}:
        raise ValueError("Building type must be Residential, Commercial, or Industrial.")

    floors_value = design.get("floors", 1)
    try:
        floors_number = float(floors_value)
    except (TypeError, ValueError) as error:
        raise ValueError("Number of floors must be an integer between 1 and 100.") from error
    if (
        isinstance(floors_value, bool)
        or not np.isfinite(floors_number)
        or not floors_number.is_integer()
        or floors_number < 1
        or floors_number > 100
    ):
        raise ValueError("Number of floors must be an integer between 1 and 100.")
    floors = int(floors_number)

    length = _positive_number(design.get("footprint_length"), "Footprint length")
    width = _positive_number(design.get("footprint_width"), "Footprint width")
    orientation = str(design.get("orientation") or "north").lower()
    if orientation not in {"north", "south", "east", "west"}:
        raise ValueError("Orientation must be north, south, east, or west.")

    rows, cols = elevation.shape
    window_rows = min(rows, max(2, int(round(rows * 0.28))))
    window_cols = min(cols, max(2, int(round(cols * 0.28))))
    best = None

    for row in range(rows - window_rows + 1):
        for col in range(cols - window_cols + 1):
            elev_window = elevation[row:row + window_rows, col:col + window_cols]
            slope_window = slope[row:row + window_rows, col:col + window_cols]
            rough_window = roughness[row:row + window_rows, col:col + window_cols]
            local_variation = float(np.ptp(elev_window))
            mean_slope = float(np.mean(slope_window))
            mean_roughness = float(np.mean(rough_window))
            window_score = (
                0.40 * (1.0 - np.clip(mean_slope / 30.0, 0.0, 1.0))
                + 0.35 * (1.0 - np.clip(local_variation / 0.6, 0.0, 1.0))
                + 0.25 * (1.0 - np.clip(mean_roughness / 0.2, 0.0, 1.0))
            )
            if best is None or window_score > best["window_score"]:
                best = {
                    "row": row,
                    "col": col,
                    "elevation": elev_window,
                    "mean_slope": mean_slope,
                    "max_slope": float(np.max(slope_window)),
                    "mean_roughness": mean_roughness,
                    "local_variation": local_variation,
                    "window_score": float(window_score),
                }

    site = best
    platform_level = float(np.median(site["elevation"]))
    delta = site["elevation"] - platform_level
    modification_threshold = 0.01
    cut_mask = delta > modification_threshold
    fill_mask = delta < -modification_threshold
    global_variation = float(np.ptp(elevation))

    slope_score = int(round(100.0 * (1.0 - np.clip(site["mean_slope"] / 30.0, 0.0, 1.0))))
    variation_score = int(round(100.0 * (1.0 - np.clip(site["local_variation"] / 0.6, 0.0, 1.0))))
    roughness_score = int(round(100.0 * (1.0 - np.clip(site["mean_roughness"] / 0.2, 0.0, 1.0))))
    terrain_variation_score = int(round(100.0 * (1.0 - np.clip(global_variation, 0.0, 1.0))))
    score = int(round(
        slope_score * 0.30
        + variation_score * 0.35
        + roughness_score * 0.20
        + terrain_variation_score * 0.15
    ))
    classification = "Suitable candidate" if score >= 75 else "Conditionally suitable" if score >= 50 else "Challenging"
    risk = "Low" if score >= 75 else "Moderate" if score >= 50 else "High"

    reasons = [
        f"The best-scoring {window_rows} × {window_cols} grid-cell candidate has a mean slope of {site['mean_slope']:.2f}% and local relative elevation variation of {site['local_variation']:.3f}.",
        f"Mean local surface roughness is {site['mean_roughness']:.3f} relative elevation units.",
    ]
    challenges = []
    if site["mean_slope"] > 10:
        challenges.append("The candidate area has appreciable slope; grading and access may require additional design.")
    if site["local_variation"] > 0.25:
        challenges.append("Elevation variation within the candidate platform may require substantial grading.")
    if site["mean_roughness"] > 0.08:
        challenges.append("Surface roughness is elevated relative to the image-derived terrain grid.")
    if not challenges:
        challenges.append("The image-derived terrain metrics show no pronounced local grading constraint at the selected candidate.")

    low_elevation_threshold = float(np.percentile(elevation, 10))
    low_area_percent = float(np.mean(site["elevation"] <= low_elevation_threshold) * 100.0)
    drainage_note = (
        "The candidate overlaps relatively low terrain; local runoff and drainage require field and hydrological investigation."
        if low_area_percent > 10
        else "Terrain imagery alone cannot establish drainage capacity or flood behavior; field and hydrological investigation is required."
    )
    cut_area_percent = float(np.mean(cut_mask) * 100.0)
    fill_area_percent = float(np.mean(fill_mask) * 100.0)

    recommendations = [
        "Survey the site and confirm the relative terrain model with a georeferenced elevation dataset.",
        "Obtain geotechnical investigation for soil bearing capacity, subsurface conditions, and foundation design.",
        "Assess drainage, groundwater, and flood conditions using field observations and authoritative hydrological data.",
        "Have a qualified engineer establish platform levels and verify earthwork quantities before design or construction.",
    ]
    if site["mean_slope"] > 10 or site["local_variation"] > 0.25:
        recommendations.insert(0, "Compare alternative platform locations and obtain a grading plan before selecting a building footprint.")

    footprint_area = length * width if length is not None and width is not None else None
    missing_data = [
        "Data unavailable – field investigation required: soil bearing capacity.",
        "Data unavailable – field investigation required: subsurface geology and groundwater.",
        "Data unavailable – field investigation required: foundation safety and structural stability.",
        "Data unavailable – field investigation required: surveyed ground scale and georeferenced elevation.",
        "Data unavailable – field investigation required: site drainage, rainfall, and flood conditions.",
    ]
    if length is None or width is None:
        missing_data.append("Data unavailable – provide both footprint dimensions to estimate building footprint area.")

    return {
        "overall_score": score,
        "classification": classification,
        "risk_classification": risk,
        "scoring_criteria": [
            {"factor": "Candidate mean slope", "weight_percent": 30, "score": slope_score, "description": "Lower image-derived slope scores higher; capped at 30%."},
            {"factor": "Candidate elevation variation", "weight_percent": 35, "score": variation_score, "description": "Lower local relative elevation range scores higher; capped at 0.6 relative units."},
            {"factor": "Candidate surface roughness", "weight_percent": 20, "score": roughness_score, "description": "Lower image-derived roughness scores higher; capped at 0.2 relative units."},
            {"factor": "Whole-terrain elevation variation", "weight_percent": 15, "score": terrain_variation_score, "description": "Lower image-derived whole-terrain range scores higher; capped at 1.0 relative unit."},
        ],
        "statistics": {
            "candidate_mean_slope_percent": site["mean_slope"],
            "candidate_max_slope_percent": site["max_slope"],
            "candidate_mean_roughness": site["mean_roughness"],
            "candidate_elevation_variation": site["local_variation"],
            "whole_terrain_elevation_variation": global_variation,
            "excavation_area_percent": cut_area_percent,
            "filling_area_percent": fill_area_percent,
            "relative_excavation_grid_units": float(np.sum(np.maximum(delta, 0.0))),
            "relative_filling_grid_units": float(np.sum(np.maximum(-delta, 0.0))),
            "candidate_low_elevation_area_percent": low_area_percent,
        },
        "candidate_platform": {
            "row": site["row"],
            "col": site["col"],
            "rows": window_rows,
            "cols": window_cols,
            "elevation": platform_level,
            "orientation": orientation,
        },
        "design": {
            "building_type": building_type,
            "floors": floors,
            "footprint_length": length,
            "footprint_width": width,
            "footprint_area_m2": footprint_area,
            "dimensions_source": "user-provided" if length is not None and width is not None else "not provided",
            "orientation_source": "user preference; no geographic reference is available",
        },
        "earthwork_map": np.where(cut_mask, 1, np.where(fill_mask, -1, 0)).astype(np.int8).tolist(),
        "reasons": reasons,
        "challenges": challenges,
        "drainage_considerations": [drainage_note],
        "foundation_concerns": [
            "Data unavailable – field investigation required: soil bearing capacity and subsurface conditions cannot be inferred from a grayscale heightmap."
        ],
        "recommendations": recommendations,
        "missing_data": missing_data,
        "limitations": "Preliminary rule-based terrain screening only. Heightmap values are relative; this report does not determine soil bearing capacity, underground geology, foundation safety, structural stability, actual earthwork volumes, or construction feasibility.",
    }
