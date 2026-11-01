"""Resolve Korean fonts explicitly for bundled headless document rendering."""
from contextlib import contextmanager
from pathlib import Path
import os
import tempfile
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent

@contextmanager
def document_environment():
    with tempfile.TemporaryDirectory(prefix="smartfarm-document-fonts-") as temp:
        dirs = [ROOT / "deck/assets/fonts", ROOT / "docs/manual/fonts",
                Path("/System/Library/Fonts"), Path("/Library/Fonts")]
        config = Path(temp) / "fonts.conf"
        config.write_text('<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>'
                          + ''.join(f'<dir>{escape(str(d))}</dir>' for d in dirs if d.exists())
                          + f'<cachedir>{escape(temp)}/cache</cachedir></fontconfig>')
        env = os.environ.copy()
        env["FONTCONFIG_FILE"] = str(config)
        yield env
