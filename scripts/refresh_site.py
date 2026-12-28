"""Tell the live site to rebuild its pages from the database. The import scripts call this when they finish;
run it yourself after changing data by hand in the Supabase SQL Editor:  py scripts/refresh_site.py

.env needs SITE_URL (e.g. https://cbcheatsheet.com) and REVALIDATE_SECRET (the same value as in Vercel).
Without them it does nothing, so local test loads never touch the live site."""
import os, sys, urllib.request

def refresh_site():
    try:
        from dotenv import load_dotenv; load_dotenv()
    except ImportError:
        pass
    site, secret = os.environ.get('SITE_URL', '').rstrip('/'), os.environ.get('REVALIDATE_SECRET', '')
    if not site or not secret:
        print('Site not refreshed (add SITE_URL and REVALIDATE_SECRET to .env to refresh it automatically).')
        return False
    req = urllib.request.Request(f'{site}/api/revalidate', method='POST', data=b'', headers={'x-refresh-secret': secret})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            print('Site refreshed: pages rebuild with the new data on their next visit.' if r.status == 200 else f'Site refresh failed ({r.status}).')
            return r.status == 200
    except Exception as e:  # never fail an import over this
        print(f'Site refresh failed ({e}). Run  py scripts/refresh_site.py  to try again.')
        return False

if __name__ == '__main__':
    sys.exit(0 if refresh_site() else 1)
