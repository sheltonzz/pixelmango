"""Build versioned WebP previews; keep the original gallery PNGs unchanged."""
import hashlib
import io
import json
from pathlib import Path
from PIL import Image, ImageOps

root = Path(__file__).resolve().parents[1] / 'public' / 'creation-center'
catalog_path = root / 'catalog.json'
catalog = json.loads(catalog_path.read_text(encoding='utf-8'))
for work in catalog:
    if not work.get('image') and not work.get('originalImage'):
        continue
    original = work.get('originalImage', work['image'])
    source = root / original.removeprefix('/creation-center/')
    with Image.open(source) as image:
        image = ImageOps.exif_transpose(image).convert('RGB')
        for kind, quality in [('thumb', 82), ('preview', 90)]:
            output = image.copy()
            if kind == 'thumb':
                output.thumbnail((960, 960), Image.Resampling.LANCZOS)
            data = io.BytesIO()
            output.save(data, format='WEBP', quality=quality, method=6)
            content = data.getvalue()
            digest = hashlib.sha256(content).hexdigest()[:12]
            name = f'{source.stem}-{kind}-{digest}.webp'
            (root / 'assets' / name).write_bytes(content)
            work['thumbnail' if kind == 'thumb' else 'image'] = '/creation-center/assets/' + name
            print(f'{source.stem} {kind}: {len(content):,} bytes')
    work['originalImage'] = original
catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
