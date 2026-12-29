"""One safe YAML reader for reviewed files; the C parser is about five times faster where it exists."""

import yaml

_Loader: type[yaml.SafeLoader] = getattr(yaml, "CSafeLoader", yaml.SafeLoader)


def safe_yaml(text: str) -> object:
    """Plain data only (the safe schema), exactly as yaml.safe_load gives it."""
    return yaml.load(text, Loader=_Loader)
