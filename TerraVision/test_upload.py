
import json
import mimetypes
import sys
import urllib.request


def upload(path):
    boundary = "----TerraVisionBoundary"
    content_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
    with open(path, "rb") as source:
        file_data = source.read()
    body = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{path}"\r\n'
        f"Content-Type: {content_type}\r\n\r\n"
    ).encode("utf-8") + file_data + f"\r\n--{boundary}--\r\n".encode("utf-8")
    request = urllib.request.Request(
        "http://127.0.0.1:5000/api/terrain/upload",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    with urllib.request.urlopen(request) as response:
        result = json.loads(response.read().decode("utf-8"))
        print("Status:", response.status)
        print("Data:", result["status"], result.get("width"), result.get("height"), result.get("data_type"))


if __name__ == "__main__":
    upload(sys.argv[1] if len(sys.argv) > 1 else "test_heightmap.png")
