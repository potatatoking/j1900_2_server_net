"""Create WebP previews alongside existing local images, preserving originals.

Maintenance helper for environments that already have Python and Pillow.
Usage: python scripts/generate-image-previews.py public/assets /path/to/uploads
The blog runtime has no Python or Pillow dependency.
"""
import argparse
import io
from pathlib import Path

from PIL import Image, ImageOps


def generate(directory):
    count = original_bytes = preview_bytes = 0
    for source in sorted(directory.iterdir()):
        if not source.is_file() or source.suffix.lower() not in {'.png', '.jpg', '.webp'}:
            continue
        with Image.open(source) as image:
            image = ImageOps.exif_transpose(image)
            image.thumbnail((1280, 1280))
            output = io.BytesIO()
            image.save(output, format='WEBP', quality=76, method=6)
            while output.tell() > 255000 and max(image.size) > 160:
                image.thumbnail((max(1, int(image.width * .75)), max(1, int(image.height * .75))))
                output = io.BytesIO()
                image.save(output, format='WEBP', quality=70, method=6)
            if output.tell() > 255000:
                raise ValueError(f'Preview exceeds 255 KB: {source.name}')
            target = directory / '.previews' / (source.name + '.webp')
            target.parent.mkdir(exist_ok=True)
            temporary = target.with_name(target.name + '.tmp')
            temporary.write_bytes(output.getvalue())
            temporary.replace(target)
            count += 1
            original_bytes += source.stat().st_size
            preview_bytes += output.tell()
    return count, original_bytes, preview_bytes


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directories', nargs='+', type=Path)
    args = parser.parse_args()
    for directory in args.directories:
        count, original, previews = generate(directory.resolve(strict=True))
        print(f'{directory}: {count} images, {original} original bytes, {previews} preview bytes')
