import heapq
import numpy as np


def _optional(payload, *keys):
    for key in keys:
        value = payload.get(key)
        if value not in (None, ""):
            return value
    return None


def assess_suitability(terrain, environmental):
    slope = np.asarray(terrain["slope_percent"], dtype=np.float32)
    obstacles = np.asarray(terrain["obstacles"], dtype=bool)
    elevation = np.asarray(terrain["elevation"], dtype=np.float32)
    mean_slope = float(np.mean(slope))
    max_slope = float(np.max(slope))
    obstacle_percent = float(np.mean(obstacles) * 100.0)

    maximum_gradient = _optional(environmental, "preferred_max_gradient")
    if maximum_gradient is not None:
        maximum_gradient = max(1.0, float(maximum_gradient))
    else:
        maximum_gradient = 12.0

    slope_ratio = mean_slope / maximum_gradient
    slope_score = int(round(np.clip(100 - max(0.0, slope_ratio - 0.5) * 50, 0, 100)))
    obstacle_score = int(round(np.clip(100 - obstacle_percent * 4.0, 0, 100)))
    variation_score = int(round(np.clip(100 - (float(elevation.max() - elevation.min()) * 55), 0, 100)))

    factor_scores = {
        "terrain_slope": {
            "score": slope_score,
            "status": "measured" if "slope_percent" in terrain else "estimated",
            "detail": f"Mean slope {mean_slope:.1f}% and maximum {max_slope:.1f}%.",
        },
        "elevation_variation": {
            "score": variation_score,
            "status": "derived",
            "detail": f"Relative elevation range is {float(elevation.max() - elevation.min()):.3f}.",
        },
        "obstacles": {
            "score": obstacle_score,
            "status": "detected",
            "detail": f"{int(np.count_nonzero(obstacles))} probable difficult regions detected.",
        },
    }

    risk_factors = []
    recommendations = []
    if mean_slope > maximum_gradient:
        risk_factors.append("Mean terrain slope exceeds the preferred road gradient.")
    if obstacle_percent > 8:
        risk_factors.append("A notable proportion of the terrain has high roughness.")
    if float(elevation.max() - elevation.min()) > 0.55:
        risk_factors.append("High relative elevation variation may increase earthworks.")

    soil = environmental.get("soil_type")
    if soil:
        soil_points = {"loamy": 85, "rocky": 55, "clay": 60, "sandy": 65, "silty": 62, "unknown": 50}
        factor_scores["soil"] = {
            "score": soil_points.get(str(soil).lower(), 50),
            "status": "user-provided",
            "detail": f"Soil type: {soil}.",
        }
        if str(soil).lower() in {"clay", "sandy", "silty"}:
            risk_factors.append("Soil type may require drainage or bearing-capacity investigation.")

    bearing = environmental.get("soil_bearing_capacity")
    if bearing not in (None, ""):
        bearing_value = float(bearing)
        bearing_score = int(np.clip((bearing_value / 300.0) * 100.0, 0, 100))
        factor_scores["soil_bearing"] = {
            "score": bearing_score,
            "status": "user-provided",
            "detail": f"Reported bearing capacity: {bearing_value:.1f} kN/m2.",
        }
    else:
        factor_scores["soil_bearing"] = {"score": None, "status": "missing", "detail": "Soil bearing capacity was not provided."}

    rainfall = environmental.get("rainfall")
    if rainfall not in (None, ""):
        rainfall_value = float(rainfall)
        rainfall_score = int(np.clip(100 - max(0.0, rainfall_value - 1000.0) / 25.0, 35, 100))
        factor_scores["rainfall"] = {"score": rainfall_score, "status": "user-provided", "detail": f"Annual rainfall: {rainfall_value:.0f} mm."}
        if rainfall_value > 2000:
            risk_factors.append("High annual rainfall may increase drainage and erosion requirements.")
    else:
        factor_scores["rainfall"] = {"score": None, "status": "missing", "detail": "Annual rainfall was not provided."}

    for field, labels in (
        ("drainage", {"poor": "Poor drainage may increase waterlogging risk.", "moderate": "Drainage requires field confirmation.", "good": None}),
        ("flood_risk", {"high": "High flood risk identified.", "medium": "Flood risk should be investigated.", "low": None}),
        ("erosion_susceptibility", {"high": "High erosion susceptibility identified.", "medium": "Moderate erosion susceptibility identified.", "low": None}),
    ):
        value = environmental.get(field)
        if value not in (None, ""):
            detail = labels.get(str(value).lower())
            if detail:
                risk_factors.append(detail)
            factor_scores[field] = {"score": None, "status": "user-provided", "detail": f"{field.replace('_', ' ').title()}: {value}."}
        else:
            factor_scores[field] = {"score": None, "status": "missing", "detail": f"{field.replace('_', ' ').title()} was not provided."}

    scored = [v["score"] for v in factor_scores.values() if v["score"] is not None]
    if len(scored) < 3:
        overall = None
        classification = "Insufficient data"
    else:
        weights = {"terrain_slope": 0.30, "elevation_variation": 0.15, "obstacles": 0.20}
        weighted = 0.0
        total_weight = 0.0
        for key in ("terrain_slope", "elevation_variation", "obstacles"):
            weighted += factor_scores[key]["score"] * weights[key]
            total_weight += weights[key]
        overall = int(round(weighted / total_weight))
        if overall >= 70:
            classification = "Suitable"
        elif overall >= 45:
            classification = "Conditionally suitable"
        else:
            classification = "Unsuitable"

    recommendations.extend([
        "Verify the terrain model against a surveyed or authoritative DEM.",
        "Complete geotechnical soil bearing and drainage investigations.",
        "Field-check high-slope and probable obstacle regions.",
    ])

    return {
        "overall_score": overall,
        "classification": classification,
        "factor_scores": factor_scores,
        "risk_factors": risk_factors,
        "recommendations": recommendations,
        "data_status": "preliminary decision support",
        "limitations": "Not a certified geotechnical assessment. Environmental scores are incomplete where inputs are missing.",
        "missing_required_for_full_assessment": [k for k, v in factor_scores.items() if v["status"] == "missing"],
    }


def find_routes(terrain, mode="risk"):
    elevation = np.asarray(terrain["elevation"], dtype=np.float32)
    slope = np.asarray(terrain["slope_percent"], dtype=np.float32)
    obstacles = np.asarray(terrain["obstacles"], dtype=bool)
    height, width = elevation.shape
    start = (0, 0)
    goal = (height - 1, width - 1)

    def heuristic(a, b):
        return float(np.hypot(a[0] - b[0], a[1] - b[1]))

    def neighbors(node):
        r, c = node
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            rr, cc = r + dr, c + dc
            if 0 <= rr < height and 0 <= cc < width:
                yield rr, cc

    def astar(risk_aware):
        queue = [(0.0, start)]
        came_from = {start: None}
        cost = {start: 0.0}
        while queue:
            _, current = heapq.heappop(queue)
            if current == goal:
                break
            for nxt in neighbors(current):
                r, c = nxt
                cr, cc = current
                diagonal = 1.414 if r != cr and c != cc else 1.0
                elevation_change = abs(float(elevation[r, c] - elevation[cr, cc]))
                step_cost = diagonal
                if risk_aware:
                    step_cost += 1.5 * elevation_change
                    step_cost += 0.08 * max(0.0, float(slope[r, c]))
                    if obstacles[r, c]:
                        step_cost += 25.0
                total = cost[current] + step_cost
                if nxt not in cost or total < cost[nxt]:
                    cost[nxt] = total
                    came_from[nxt] = current
                    heapq.heappush(queue, (total + heuristic(nxt, goal), nxt))
        if goal not in came_from:
            return [], 0.0
        path = []
        node = goal
        while node is not None:
            path.append(node)
            node = came_from[node]
        path.reverse()
        length = sum(
            1.414 if path[i][0] != path[i - 1][0] and path[i][1] != path[i - 1][1] else 1.0
            for i in range(1, len(path))
        )
        return path, float(length)

    shortest_path, shortest_length = astar(False)
    risk_path, risk_length = astar(True)

    def summarize(path, route_kind, length):
        if not path:
            return {
                "kind": route_kind,
                "points": [],
                "distance": 0.0,
                "difficulty": 0.0,
                "risk_exposure": 0.0,
                "relative_cost": None,
                "earthwork": {"cut_grid_cell_units": 0.0, "fill_grid_cell_units": 0.0},
            }
        values = slope[[r for r, _ in path], [c for _, c in path]]
        obstacle_count = sum(1 for r, c in path if obstacles[r, c])
        difficulty = float(np.mean(values))
        risk_exposure = float(obstacle_count / max(1, len(path)))
        relative_cost = float(length * (1.0 + 0.03 * difficulty + 0.5 * risk_exposure))
        route_elevations = np.asarray([elevation[r, c] for r, c in path], dtype=np.float32)
        design_profile = np.linspace(route_elevations[0], route_elevations[-1], len(path))
        grade_difference = route_elevations - design_profile
        return {
            "kind": route_kind,
            "points": [{"row": r, "col": c} for r, c in path],
            "distance": round(length, 2),
            "difficulty": round(difficulty, 2),
            "risk_exposure": round(risk_exposure * 100.0, 2),
            "relative_cost": round(relative_cost, 2),
            "earthwork": {
                "cut_grid_cell_units": round(float(np.sum(np.maximum(grade_difference, 0.0))), 3),
                "fill_grid_cell_units": round(float(np.sum(np.maximum(-grade_difference, 0.0))), 3),
            },
        }

    return [
        summarize(shortest_path, "shortest-distance", shortest_length),
        summarize(risk_path, "terrain-risk-aware", risk_length),
    ]
