"""Public functional checks for the fictional catalog."""

import unittest

from catalog import FILTER_LABEL, available_items


class CatalogTests(unittest.TestCase):
    def test_label(self):
        self.assertEqual(FILTER_LABEL, "Availability")

    def test_filter(self):
        items = [{"name": "Fictional A", "available": True},
                 {"name": "Fictional B", "available": False}]
        self.assertEqual(available_items(items), [items[0]])


if __name__ == "__main__":
    unittest.main()
