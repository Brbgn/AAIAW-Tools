"""Fictional inventory example for a bounded integration smoke test."""

FILTER_LABEL = "Availablity"


def available_items(items):
    return [item for item in items if item["available"]]
