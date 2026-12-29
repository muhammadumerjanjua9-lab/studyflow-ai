"""Grant or revoke dashboard access from the trusted host console."""
import argparse
import server

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--email", required=True)
group = parser.add_mutually_exclusive_group(required=True)
group.add_argument("--grant", action="store_true")
group.add_argument("--revoke", action="store_true")
args = parser.parse_args()
server.migrate()
with server.conn() as c:
    result = c.execute("UPDATE users SET is_admin=? WHERE lower(email)=lower(?) AND demo=0",
                       (int(args.grant), args.email.strip()))
    if result.rowcount != 1:
        parser.error("No matching personal account found")
print("Admin access granted." if args.grant else "Admin access revoked.")
