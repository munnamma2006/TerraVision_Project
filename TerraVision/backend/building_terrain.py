import numpy as np
from PIL import Image, UnidentifiedImageError

from terrain_input import analyze_terrain

MAX_IMAGE_DIMENSION = 8192
MAX_IMAGE_PIXELS = 40_000_000
GRID_SIZE = 128


def process_building_heightmap(image_file):
    try:
        with Image.open(image_file) as image:
            if image.format not in {"PNG", "JPEG"}:
                raise ValueError("Unsupported image format. Upload a PNG or JPEG image.")
            if image.width < 2 or image.height < 2:
                raise ValueError("Image dimensions must be at least 2 × 2 pixels.")
            if image.width > MAX_IMAGE_DIMENSION or image.height > MAX_IMAGE_DIMENSION:
                raise ValueError("Image dimensions exceed the 8192-pixel limit.")
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise ValueError("Image exceeds the 40-megapixel processing limit.")

            image.load()
            grayscale = image.convert("L")
        grayscale.thumbnail((GRID_SIZE, GRID_SIZE), Image.Resampling.LANCZOS)
        if grayscale.width < 2 or grayscale.height < 2:
            raise ValueError("The resized elevation grid must be at least 2 × 2 pixels.")
        elevation = np.asarray(grayscale, dtype=np.float32) / 255.0
    except UnidentifiedImageError as error:
        raise ValueError("The uploaded file is not a readable PNG or JPEG image.") from error
    except Image.DecompressionBombError as error:
        raise ValueError("Image exceeds Pillow's safe decoding limit.") from error
    except OSError as error:
        raise ValueError("The uploaded image could not be decoded.") from error

    return analyze_terrain(elevation, data_type="image-derived-relative")
