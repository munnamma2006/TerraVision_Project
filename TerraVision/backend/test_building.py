import io
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))

from building_analytics import assess_building_suitability
from building_terrain import process_building_heightmap
from terrain_analytics import find_routes
from terrain_input import analyze_terrain
from app import app


class BuildingTerrainTests(unittest.TestCase):
    def test_building_heightmap_is_grayscale_relative_and_bounded(self):
        source = Image.new("RGB", (256, 128))
        source.putdata([(value, value, value) for value in range(256) for _ in range(128)])
        image_buffer = io.BytesIO()
        source.save(image_buffer, format="PNG")
        image_buffer.seek(0)

        terrain = process_building_heightmap(image_buffer)

        self.assertEqual(terrain["data_type"], "image-derived-relative")
        self.assertLessEqual(max(terrain["width"], terrain["height"]), 128)
        self.assertAlmostEqual(terrain["statistics"]["minimum"], 0.0, places=2)
        self.assertAlmostEqual(terrain["statistics"]["maximum"], 1.0, places=2)

    def test_building_heightmap_rejects_non_image_data(self):
        with self.assertRaisesRegex(ValueError, "not a readable"):
            process_building_heightmap(io.BytesIO(b"not an image"))

    def test_assessment_returns_candidate_and_explicit_missing_data(self):
        elevation = np.tile(np.linspace(0.2, 0.8, 24, dtype=np.float32), (24, 1))
        terrain = analyze_terrain(elevation, data_type="image-derived-relative")

        result = assess_building_suitability(terrain, {
            "building_type": "Commercial",
            "floors": 3,
            "footprint_length": 20,
            "footprint_width": 12,
        })

        self.assertGreaterEqual(result["overall_score"], 0)
        self.assertLessEqual(result["overall_score"], 100)
        self.assertEqual(result["design"]["footprint_area_m2"], 240)
        self.assertIn("Data unavailable – field investigation required", " ".join(result["missing_data"]))
        self.assertTrue(all(value in {-1, 0, 1} for row in result["earthwork_map"] for value in row))
        self.assertIn("soil bearing capacity", result["foundation_concerns"][0])

    def test_assessment_rejects_mismatched_and_invalid_design_inputs(self):
        terrain = analyze_terrain(np.zeros((8, 8), dtype=np.float32))
        mismatched = dict(terrain, roughness=np.zeros((4, 4), dtype=np.float32).tolist())
        with self.assertRaisesRegex(ValueError, "matching dimensions"):
            assess_building_suitability(mismatched)
        with self.assertRaisesRegex(ValueError, "positive"):
            assess_building_suitability(terrain, {"footprint_length": -1})

    def test_building_upload_and_analysis_endpoints_integrate(self):
        source = Image.new("L", (16, 16))
        source.putdata([index % 256 for index in range(256)])
        image_buffer = io.BytesIO()
        source.save(image_buffer, format="PNG")
        image_buffer.seek(0)
        client = app.test_client()

        upload = client.post(
            "/api/building/terrain/upload",
            data={"file": (image_buffer, "terrain.png")},
            content_type="multipart/form-data",
        )
        self.assertEqual(upload.status_code, 200)
        terrain = upload.get_json()

        analysis = client.post("/api/building/analysis", json={
            "terrain": terrain,
            "design": {"building_type": "Residential", "floors": 2},
        })
        self.assertEqual(analysis.status_code, 200)
        self.assertEqual(analysis.get_json()["status"], "success")
        self.assertIn("scoring_criteria", analysis.get_json())

    def test_building_endpoints_report_invalid_inputs(self):
        client = app.test_client()
        missing_file = client.post("/api/building/terrain/upload", data={})
        self.assertEqual(missing_file.status_code, 400)
        invalid_analysis = client.post("/api/building/analysis", json={"terrain": {}})
        self.assertEqual(invalid_analysis.status_code, 400)

    def test_existing_road_route_alternatives_remain_available(self):
        terrain = analyze_terrain(np.zeros((8, 8), dtype=np.float32))
        routes = find_routes(terrain)

        self.assertEqual([route["kind"] for route in routes], ["shortest-distance", "terrain-risk-aware"])
        self.assertTrue(all(route["points"] for route in routes))
        self.assertTrue(all("earthwork" in route for route in routes))
        response = app.test_client().post("/api/routes", json={"terrain": terrain})
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(response.get_json()["recommendation"])
        self.assertIn("equal plan-area", response.get_json()["earthwork_assumptions"])


if __name__ == "__main__":
    unittest.main()
