"""
Image to ASCII Art Converter - Flask Backend
--------------------------------------------
This backend receives an uploaded image from the browser, processes it
in memory using Pillow (PIL), converts pixel brightness values into ASCII
characters, and returns the resulting ASCII art as JSON.

No uploaded images are saved permanently to disk.
"""

from pathlib import Path

from flask import Flask, jsonify, render_template, request
from PIL import Image, ImageOps, UnidentifiedImageError
from werkzeug.exceptions import RequestEntityTooLarge

# Create the Flask application instance.
# Flask automatically looks for HTML files in "templates/"
# and CSS/JS files in "static/".
app = Flask(__name__)

# Limit uploaded files to 10 MB to protect server memory.
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

# Allowed file extensions (lowercase) and Pillow format names.
ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP"}

# Ordered from darkest ("@") to lightest (" ").
# Dark pixels get dense characters; bright pixels get lighter characters.
ASCII_CHARACTERS = "@%#*+=-:. "

# Default width (in characters) of the generated ASCII art.
DEFAULT_ASCII_WIDTH = 100

# Monospace characters are roughly twice as tall as they are wide.
# Multiplying the scaled height by this factor stops the output from
# looking vertically stretched.
CHAR_ASPECT_RATIO = 0.55


def is_allowed_extension(filename):
    """Return True if the filename has one of the supported image extensions."""
    if not filename or "." not in filename:
        return False

    extension = filename.rsplit(".", 1)[1].lower()
    return extension in ALLOWED_EXTENSIONS


def prepare_image_for_grayscale(image):
    """
    Correct image orientation and flatten transparency onto a white background.

    Why this matters:
    - Photos from phones sometimes store rotation in EXIF metadata.
    - Transparent PNG/WEBP images have an alpha channel. If we convert them
      directly to grayscale, transparent areas can turn solid black ("@").
    """
    # Apply EXIF orientation so portrait photos stay upright.
    image = ImageOps.exif_transpose(image)

    # Check if the image has transparency (RGBA, LA, or palette with transparency).
    has_transparency = (
        image.mode in ("RGBA", "LA")
        or (image.mode == "P" and "transparency" in image.info)
    )

    if has_transparency:
        rgba_image = image.convert("RGBA")
        # Create a plain white background and paste the image on top using
        # its alpha channel as a mask.
        white_background = Image.new("RGB", rgba_image.size, (255, 255, 255))
        white_background.paste(rgba_image, mask=rgba_image.split()[3])
        return white_background

    return image


def resize_image_for_ascii(image, target_width=DEFAULT_ASCII_WIDTH):
    """
    Resize the image to target_width characters while keeping its approximate
    aspect ratio after adjusting for tall monospace characters.
    """
    original_width, original_height = image.size

    if original_width == 0 or original_height == 0:
        raise ValueError("Image has invalid dimensions.")

    aspect_ratio = original_height / original_width
    target_height = max(1, int(target_width * aspect_ratio * CHAR_ASPECT_RATIO))

    return image.resize((target_width, target_height))


def brightness_to_ascii(brightness):
    """
    Map a single grayscale brightness value (0-255) to an ASCII character.

    Using len(ASCII_CHARACTERS) // 256 splits 0-255 into 10 even buckets:
    - 0-25   (darkest)  -> index 0 -> "@"
    - 231-255 (lightest) -> index 9 -> " "
    """
    char_index = (brightness * len(ASCII_CHARACTERS)) // 256
    return ASCII_CHARACTERS[char_index]


def convert_image_to_ascii(file_stream, width=DEFAULT_ASCII_WIDTH):
    """
    Open an uploaded image stream in memory and convert it into ASCII text.

    Returns a dictionary containing the ASCII text along with its character
    dimensions (columns and rows).
    """
    with Image.open(file_stream) as raw_image:
        # Verify the actual image data matches a supported format,
        # not just the file extension in the filename.
        if raw_image.format not in ALLOWED_PIL_FORMATS:
            raise UnidentifiedImageError("Unsupported image format.")

        # 1. Fix rotation and handle transparent backgrounds.
        clean_image = prepare_image_for_grayscale(raw_image)

        # 2. Convert to grayscale mode ("L" = 8-bit luminance, 0 to 255).
        grayscale_image = clean_image.convert("L")

        # 3. Resize so the ASCII output fits nicely on screen.
        resized_image = resize_image_for_ascii(grayscale_image, target_width=width)
        char_width, char_height = resized_image.size

        # 4. Read every pixel row by row and build the ASCII lines.
        ascii_rows = []
        for y in range(char_height):
            row_chars = []
            for x in range(char_width):
                pixel_brightness = resized_image.getpixel((x, y))
                row_chars.append(brightness_to_ascii(pixel_brightness))
            ascii_rows.append("".join(row_chars))

        ascii_art = "\n".join(ascii_rows)

        return {
            "ascii": ascii_art,
            "width": char_width,
            "height": char_height,
        }


@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(_error):
    """Return a clean JSON error when an uploaded file exceeds 10 MB."""
    return jsonify({"error": "File is too large. Please upload an image under 10 MB."}), 413


@app.route("/")
def index():
    """Serve the main single-page HTML template."""
    return render_template("index.html")


@app.route("/api/convert", methods=["POST"])
def api_convert():
    """
    API endpoint that accepts an image upload (multipart/form-data under the
    key "image") and returns the generated ASCII art as JSON.
    """
    # Check that an "image" file field was included in the request.
    if "image" not in request.files:
        return jsonify({"error": "No image file was uploaded."}), 400

    uploaded_file = request.files["image"]

    # Check that the user actually picked a file.
    if not uploaded_file or uploaded_file.filename == "":
        return jsonify({"error": "Please select an image file first."}), 400

    # Validate the filename extension before trying to open the file.
    if not is_allowed_extension(uploaded_file.filename):
        return jsonify({
            "error": "Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image."
        }), 400

    try:
        # Process directly from uploaded_file.stream (in memory, nothing saved).
        result = convert_image_to_ascii(uploaded_file.stream)
        base_name = Path(uploaded_file.filename).stem or "ascii-art"
        result["filename"] = f"{base_name}_ascii.txt"
        return jsonify(result), 200

    except UnidentifiedImageError:
        return jsonify({
            "error": "Could not read this file as a valid JPG, PNG, or WEBP image."
        }), 400

    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    except OSError:
        return jsonify({
            "error": "The uploaded image appears to be corrupted or incomplete."
        }), 400

    except Exception:
        return jsonify({
            "error": "An unexpected error occurred while converting the image."
        }), 500


if __name__ == "__main__":
    # Start the local development server on http://127.0.0.1:5000
    # debug=True enables helpful error messages and auto-reload during learning.
    app.run(debug=True, host="127.0.0.1", port=5000)
