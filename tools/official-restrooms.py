"""Gathers official US restroom lists into one JSON file.

    python3 tools/official-restrooms.py out.json

Sources: NYC Open Data "Public Restrooms" (i7jb-7jku) and the US DOT truck stop parking inventory
(a US government work), keeping only stops whose name says rest area, welcome center or service plaza.
"""
import json, re, sys, urllib.parse, urllib.request

def get(url, **params):
    req = urllib.request.Request(url + '?' + urllib.parse.urlencode(params), headers={'User-Agent': 'restroom-import'})
    return json.load(urllib.request.urlopen(req, timeout=40))

def clock(text):
    m = re.fullmatch(r'(\d{1,2})(?::(\d\d))?\s*([ap])m', text.strip().lower())
    return None if not m else (int(m[1]) % 12 + (12 if m[3] == 'p' else 0)) * 60 + int(m[2] or 0)

def hours(text):
    """OpenStreetMap-style hours when every line is clear; otherwise None (unknown beats wrong)."""
    days = {}
    for line in filter(None, (l.strip() for l in (text or '').splitlines())):
        m = re.fullmatch(r'(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day[:\s]+(.+)', line)
        if not m: return None
        day = {'Tues': 'Tu', 'Thurs': 'Th'}.get(m[1], m[1][:2])
        if m[2].strip().lower() == 'closed': days[day] = 'off'; continue
        span = [clock(t) for t in re.split(r'\s*[-\u2013]\s*', m[2].strip())]
        if len(span) != 2 or None in span or span[1] <= span[0]: return None
        days[day] = '-'.join(f'{t // 60:02}:{t % 60:02}' for t in span)
    return '; '.join(f'{d} {h}' for d, h in days.items()) if len(days) == 7 else None

out = []
for r in get('https://data.cityofnewyork.us/resource/i7jb-7jku.json', **{'$limit': 5000}):
    if r.get('status') != 'Operational' or r.get('open') == 'Future' or not r.get('latitude'): continue
    access, changing = r.get('accessibility'), r.get('changing_stations', '')
    out.append(dict(source='nyc', name=r['facility_name'].strip(), lat=float(r['latitude']), lon=float(r['longitude']),
        wheelchair={'Fully Accessible': True, 'Not Accessible': False}.get(access),
        changing=True if 'Yes' in changing else False if changing == 'No' else None,
        hours=hours(r.get('hours_of_operation')), seasonal=r.get('open') == 'Seasonal'))

dot = 'https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Truck_Stop_Parking/FeatureServer/0/query'
for f in get(dot, where='1=1', outFields='nhs_rest_stop,highway_route,state,latitude,longitude', returnGeometry='false', f='json')['features']:
    r = f['attributes']
    name = (r['nhs_rest_stop'] or '').strip()
    if not re.search(r'\brest\b|welcome|plaza', name, re.I) or re.search(r'weigh|closed', name, re.I) or not r['latitude']: continue
    out.append(dict(source='usdot', name=f"{name}, {r['highway_route']}" if r['highway_route'] else name, lat=r['latitude'], lon=r['longitude'],
        wheelchair=None, changing=None, hours=None, seasonal=False))

json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
print(len(out), {s: sum(x['source'] == s for x in out) for s in ('nyc', 'usdot')}, 'with hours:', sum(bool(x['hours']) for x in out))
