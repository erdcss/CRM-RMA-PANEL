#!/usr/bin/env python3
"""Resolve App Store profiles for Business and its widget using the installed distribution certificate."""
import base64
import datetime
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

TEAM = "U3WGSDJCT2"
BASE = "com.caliskangroup.business"
GROUP = "group.com.caliskangroup.business"
TARGETS = (BASE, BASE + ".ExpoWidgetsTarget")

def apple(*args):
    result = subprocess.run(["app-store-connect", *args, "--json", "--no-color"],
                            check=True, stdout=subprocess.PIPE)
    return json.loads(result.stdout)

def sha1(data):
    return hashlib.sha1(data).hexdigest().upper()

def profile_bytes(profile):
    encoded = profile.get("attributes", {}).get("profileContent")
    if not encoded:
        profile = apple("profiles", "get", profile["id"])
        encoded = profile["attributes"]["profileContent"]
    return base64.b64decode(encoded)

def inspect_profile(raw, directory, bundle):
    path = directory / "candidate.mobileprovision"
    path.write_bytes(raw)
    parsed = plistlib.loads(subprocess.check_output(["security", "cms", "-D", "-i", str(path)]))
    ent = parsed.get("Entitlements", {})
    expires = parsed["ExpirationDate"]
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=datetime.timezone.utc)
    valid = (
        TEAM in parsed.get("TeamIdentifier", [])
        and ent.get("application-identifier") == TEAM + "." + bundle
        and GROUP in ent.get("com.apple.security.application-groups", [])
        and not ent.get("get-task-allow", False)
        and not parsed.get("ProvisionedDevices")
        and not parsed.get("ProvisionsAllDevices", False)
        and expires > datetime.datetime.now(datetime.timezone.utc)
    )
    certs = {sha1(cert) for cert in parsed.get("DeveloperCertificates", [])}
    return parsed, valid, certs

def main(output):
    output.mkdir(parents=True, exist_ok=True)
    identities = subprocess.check_output(["security", "find-identity", "-v", "-p", "codesigning"], text=True)
    installed = set(re.findall(r"\b[0-9A-F]{40}\b", identities))
    certificates = apple("certificates", "list", "--profile-type", "IOS_APP_STORE")
    matched = [c for c in certificates if sha1(base64.b64decode(c["attributes"]["certificateContent"])) in installed]
    if len(matched) != 1:
        raise SystemExit(f"Expected exactly one installed Apple distribution identity; found {len(matched)}. No certificate was created or revoked.")
    certificate = matched[0]
    fingerprint = sha1(base64.b64decode(certificate["attributes"]["certificateContent"]))
    with tempfile.TemporaryDirectory() as temp:
        directory = Path(temp)
        for bundle in TARGETS:
            ids = apple("bundle-ids", "list", "--bundle-id-identifier", bundle, "--strict-match-identifier")
            ids = [item for item in ids if item["attributes"]["identifier"] == bundle]
            if len(ids) != 1:
                raise SystemExit("Apple bundle identifier not found uniquely: " + bundle)
            resource_id = ids[0]["id"]
            profiles = apple("bundle-ids", "profiles", "--bundle-ids", resource_id,
                             "--type", "IOS_APP_STORE", "--state", "ACTIVE")
            selected = None
            for profile in profiles:
                raw = profile_bytes(profile)
                parsed, valid, fingerprints = inspect_profile(raw, directory, bundle)
                if valid and fingerprint in fingerprints:
                    selected = (raw, parsed)
                    break
            if selected is None:
                print("Creating missing App Store profile for " + bundle, flush=True)
                profile = apple("profiles", "create", resource_id, "--certificate-ids",
                                certificate["id"], "--type", "IOS_APP_STORE",
                                "--name", "Codemagic Business " + bundle.split(".")[-1] + " " +
                                datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d%H%M%S"))
                raw = profile_bytes(profile)
                parsed, valid, fingerprints = inspect_profile(raw, directory, bundle)
                if not valid or fingerprint not in fingerprints:
                    raise SystemExit("Apple profile lacks the required App Group or matching signing certificate: " + bundle)
                selected = (raw, parsed)
            raw, parsed = selected
            name = parsed["UUID"] + ".mobileprovision"
            destination = output / name
            destination.write_bytes(raw)
            xcode_profiles = Path.home() / "Library/Developer/Xcode/UserData/Provisioning Profiles"
            xcode_profiles.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(destination, xcode_profiles / name)
            print("Verified App Store profile and App Group for " + bundle, flush=True)

if __name__ == "__main__":
    main(Path(sys.argv[1]))
