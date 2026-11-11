"""Team-name grouping shared by the team scripts."""
import re

GENERIC = re.compile(r"\b(racing|race team|motorsports?|motor sports|inc|llc|l\.l\.c|enterprises?|the)\b")

def team_key(name):
    """'Keith Kunz Motorsports - Curb Agajanian' and 'Keith Kunz-Curb-Agajanian' -> 'keith kunz curb agajanian'."""
    s = (name or '').lower().replace('&', ' and ').replace('’', "'")
    s = GENERIC.sub(' ', s)
    s = re.sub(r"[^a-z0-9 ]", ' ', s)
    return ' '.join(s.split())

def sponsor_key(s):
    s = re.sub(r"[^a-z0-9 ]", ' ', (s or '').lower().replace('’', "'"))
    s = re.sub(r"\b(inc|llc|co|com|the|racing|products?)\b", ' ', s)
    return ' '.join(s.split())
