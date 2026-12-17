import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from scripts import onboarder_helper


class OnboarderTypeTests(unittest.TestCase):
    def test_type_is_optional_and_must_be_single_text(self):
        self.assertEqual(onboarder_helper.normalize_metadata({"title": "Scan"})["type"], "")
        for value in (["Map"], "Map, Sticker"):
            with self.subTest(value=value), self.assertRaises(onboarder_helper.ProcessingError):
                onboarder_helper.normalize_metadata({"title": "Scan", "type": value})

    def test_type_survives_preview_and_save(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            items_path = root / "items.json"
            items_path.write_text("[]", encoding="utf-8")
            metadata = onboarder_helper.normalize_metadata(
                {"title": "Scan", "type": " Map ", "tags": ["Florida", "Golf"]}
            )
            with (
                patch.object(onboarder_helper, "OUTPUT_DIR", root / "onboarded"),
                patch.object(onboarder_helper, "ITEMS_PATH", items_path),
                patch.object(
                    onboarder_helper,
                    "crop_transparent_scan",
                    return_value=Image.new("RGBA", (10, 10), (0, 0, 0, 255)),
                ),
            ):
                preview = onboarder_helper.create_preview(b"", metadata)
                preview_id = preview["previewId"]
                result = onboarder_helper.create_preview_tiles(preview_id)
                self.assertEqual(result["item"]["type"], "Map")
                onboarder_helper.save_preview(preview_id)

            saved = json.loads(items_path.read_text(encoding="utf-8"))
            self.assertEqual(saved[0]["type"], "Map")
            self.assertEqual(saved[0]["tags"], ["Florida", "Golf"])


if __name__ == "__main__":
    unittest.main()
