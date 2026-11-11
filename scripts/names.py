"""Driver name normalization shared by every import."""
import re, unicodedata

SUFFIX = re.compile(r'\b(jr|sr|ii|iii|iv)\b\.?$')

def normalize(name):
    """'Jerry Coons Jr.' -> ('jerry coons', 'jr'); 'C.J. Leary' -> ('cj leary', ''). Punctuation and accents ignored."""
    s = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"[.'’`]", '', s)          # C.J. -> cj, O'Keefe -> okeefe
    s = re.sub(r'[,\-]', ' ', s)            # Price-Miller -> price miller
    s = re.sub(r'\s+', ' ', s).strip()
    m = SUFFIX.search(s)
    suffix = m.group(1) if m else ''
    return SUFFIX.sub('', s).strip(), suffix

def key(name):
    base, suffix = normalize(name)
    return f'{base}|{suffix}'
