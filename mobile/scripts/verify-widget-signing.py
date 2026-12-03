"""Read local signing profiles without printing profile contents or credentials."""
import datetime
import pathlib
import plistlib
import subprocess

TEAM = "U3WGSDJCT2"
GROUP = "group.com.caliskangroup.rma.widgets"
BUNDLES = {"com.caliskangroup.rma", "com.caliskangroup.rma.widgets"}
roots = [
    pathlib.Path.home() / "Library/MobileDevice/Provisioning Profiles",
    pathlib.Path.home() / "Library/Developer/Xcode/UserData/Provisioning Profiles",
]
matched = set()
for root in roots:
    for profile in root.glob("*.mobileprovision"):
        try:
            raw = subprocess.check_output(["security", "cms", "-D", "-i", str(profile)], stderr=subprocess.DEVNULL)
            data = plistlib.loads(raw)
            ent = data.get("Entitlements", {})
            app = ent.get("application-identifier", "")
            bundle = app.split(".", 1)[1] if "." in app else ""
            expires = data.get("ExpirationDate")
            if (
                bundle in BUNDLES and TEAM in data.get("TeamIdentifier", [])
                and GROUP in ent.get("com.apple.security.application-groups", [])
                and not ent.get("get-task-allow", False)
                and not data.get("ProvisionedDevices") and not data.get("ProvisionsAllDevices", False)
                and expires and expires.replace(tzinfo=datetime.timezone.utc) > datetime.datetime.now(datetime.timezone.utc)
            ):
                matched.add(bundle)
        except (OSError, ValueError, subprocess.CalledProcessError):
            continue
missing = BUNDLES - matched
if missing:
    raise SystemExit("Missing valid App Store signing profiles with App Group capability: " + ", ".join(sorted(missing)))
print("Both host and widget App Group signing profiles verified.")
