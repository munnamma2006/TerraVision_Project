
import numpy as np
from PIL import Image

SIZE = 128

# Coordinate grid
x = np.linspace(-3, 3, SIZE)
y = np.linspace(-3, 3, SIZE)
X, Y = np.meshgrid(x, y)

terrain = np.zeros((SIZE, SIZE), dtype=np.float32)

# 1. Create mountain formations
peaks = [
    (-1.8, -1.5, 3.5, 0.42, 0.65),
    (0.8, -1.8, 4.0, 0.48, 0.75),
    (1.8, 1.2, 3.0, 0.55, 0.65),
    (-1.2, 1.5, 2.8, 0.45, 0.65),
    (0.1, 0.2, 2.5, 0.55, 0.65),
]

for px, py, height, sx, sy in peaks:
    distance = (
        ((X - px) / sx) ** 2
        + ((Y - py) / sy) ** 2
    )

    # Sharper mountain peaks
    terrain += height * np.exp(-distance * 1.3)

# 2. Create elongated mountain ridges
ridge1 = np.exp(-((Y - 0.35 * X - 0.2) / 0.17) ** 2)
ridge2 = np.exp(-((Y + 0.65 * X + 0.8) / 0.20) ** 2)
ridge3 = np.exp(-((Y - 0.9 * X + 1.2) / 0.24) ** 2)

terrain += 1.5 * ridge1
terrain += 1.2 * ridge2
terrain += 0.8 * ridge3

# 3. Generate multi-scale noise
rng = np.random.default_rng(42)

def create_noise(size, scale):
    small = rng.random((scale, scale)).astype(np.float32)

    noise_image = Image.fromarray(
        (small * 255).astype(np.uint8)
    )

    noise_image = noise_image.resize(
        (size, size),
        Image.Resampling.BICUBIC
    )

    return np.asarray(noise_image, dtype=np.float32) / 255.0

large_noise = create_noise(SIZE, 8)
medium_noise = create_noise(SIZE, 24)
fine_noise = rng.random((SIZE, SIZE)).astype(np.float32)

terrain += (large_noise - 0.5) * 0.8
terrain += (medium_noise - 0.5) * 0.45
terrain += (fine_noise - 0.5) * 0.18

# 4. Add ridged surface variation
ridge_detail = 1 - np.abs(
    np.sin(5 * X + 3 * Y)
    * np.cos(4 * Y - 2 * X)
)

terrain += ridge_detail * 0.25

# 5. Normalize elevation
terrain -= terrain.min()
terrain /= terrain.max()

# Increase elevation contrast
terrain = terrain ** 0.85

heightmap = (terrain * 255).astype(np.uint8)

# Save image
Image.fromarray(heightmap, mode="L").save(
    "rugged_heightmap_v2.png"
)

print("Advanced rugged heightmap generated!")
print("Resolution:", SIZE, "x", SIZE)
print("Output: rugged_heightmap_v2.png")
