"""Fetch the pinned JUCE source for Android or Windows, without a Windows toolchain."""
import hashlib
from pathlib import Path
import shutil
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1]
target = root / 'native/vendor'
cache = root / 'native/toolchain/JUCE-8.0.12.zip'
expected = '91ceb4b54f9cc763884f6285fcfee4372fbe72d33061a339255cee2957e34ad8'
cache.parent.mkdir(parents=True, exist_ok=True)
if not cache.exists():
    urllib.request.urlretrieve('https://codeload.github.com/juce-framework/JUCE/zip/refs/tags/8.0.12', cache)
if hashlib.sha256(cache.read_bytes()).hexdigest() != expected:
    raise ValueError('JUCE source checksum mismatch')
if not (target / 'JUCE-8.0.12/modules/juce_core/juce_core.cpp').exists():
    with zipfile.ZipFile(cache) as archive:
        for item in archive.infolist():
            dest = (target / item.filename).resolve()
            if not dest.is_relative_to(target.resolve()):
                raise ValueError('Unsafe archive path')
            if item.is_dir():
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(item) as source, dest.open('wb') as out:
                shutil.copyfileobj(source, out)
print('JUCE 8.0.12 source verified and ready')
