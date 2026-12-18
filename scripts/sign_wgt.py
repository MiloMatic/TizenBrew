#!/usr/bin/env python3
"""Package and sign TizenBrew Standalone (.wgt) with author + distributor PKCS#12 certs."""

import base64
import hashlib
import io
import os
import sys
import urllib.parse
import zipfile

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs12

DSIG = "http://www.w3.org/2000/09/xmldsig#"
DSP = "http://www.w3.org/2009/xmldsig-properties"
SIG_FILES = ("author-signature.xml", "signature1.xml")


def _esc(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\r", "&#xD;")


def _attr(text):
    return _esc(text).replace('"', "&quot;").replace("\t", "&#x9;").replace("\n", "&#xA;")


def _b64(data):
    return base64.b64encode(data).decode()


def _prop_object(sig_id, with_ns):
    role = "author" if sig_id == "AuthorSignature" else "distributor"
    ns = f' xmlns="{DSIG}"' if with_ns else ""

    def prop(pid, name, uri):
        uri_attr = f' URI="{uri}"' if uri else ""
        return (
            f'<SignatureProperty Id="{pid}" Target="#{sig_id}">'
            f"<dsp:{name}{uri_attr}></dsp:{name}></SignatureProperty>"
        )

    return (
        f'<Object{ns} Id="prop"><SignatureProperties xmlns:dsp="{DSP}">'
        + prop("profile", "Profile", "http://www.w3.org/ns/widgets-digsig#profile")
        + prop("role", "Role", f"http://www.w3.org/ns/widgets-digsig#role-{role}")
        + prop("identifier", "Identifier", None)
        + "</SignatureProperties></Object>"
    )


def _signed_info(files, prop_digest, with_ns):
    ns = f' xmlns="{DSIG}"' if with_ns else ""
    refs = "".join(
        f'<Reference URI="{_attr(urllib.parse.quote(name, safe="/"))}">'
        f'<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>'
        f"<DigestValue>{_b64(hashlib.sha512(data).digest())}</DigestValue></Reference>"
        for name, data in files
    )
    return (
        f"<SignedInfo{ns}>"
        '<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>'
        '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha512"></SignatureMethod>'
        + refs
        + '<Reference URI="#prop"><Transforms>'
        '<Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform></Transforms>'
        '<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod>'
        f"<DigestValue>{prop_digest}</DigestValue></Reference></SignedInfo>"
    )


def _wrap76(s):
    return "\n".join(s[i : i + 76] for i in range(0, len(s), 76))


def _signature(sig_id, files, key, chain):
    prop_digest = _b64(hashlib.sha512(_prop_object(sig_id, True).encode()).digest())
    signed_info = _signed_info(files, prop_digest, True).encode()
    sig = key.sign(signed_info, padding.PKCS1v15(), hashes.SHA512())
    certs = "".join(
        f"<X509Certificate>\n{_wrap76(_b64(c.public_bytes(serialization.Encoding.DER)))}\n</X509Certificate>"
        for c in chain
    )
    return (
        f'<Signature xmlns="{DSIG}" Id="{sig_id}">'
        + _signed_info(files, prop_digest, False)
        + f"<SignatureValue>{_b64(sig)}</SignatureValue>"
        + f"<KeyInfo><X509Data>{certs}</X509Data></KeyInfo>"
        + _prop_object(sig_id, False)
        + "</Signature>"
    ).encode()


def _load_p12(path, password):
    with open(path, "rb") as f:
        key, cert, extra = pkcs12.load_key_and_certificates(f.read(), password.encode())
    chain = [cert] + [c for c in extra if c.subject != c.issuer]
    return key, chain


def collect_app_files(app_root):
    files = []
    for rel in ("config.xml", "icon.png", "service-nextgen/service/dist/index.js"):
        full = os.path.join(app_root, rel)
        with open(full, "rb") as f:
            files.append((rel, f.read()))

    ui_dist = os.path.join(app_root, "tizenbrew-ui/dist")
    for root, _dirs, names in os.walk(ui_dist):
        for name in sorted(names):
            if name.startswith("."):
                continue
            full = os.path.join(root, name)
            rel = os.path.relpath(full, app_root).replace(os.sep, "/")
            with open(full, "rb") as f:
                files.append((rel, f.read()))

    files.sort(key=lambda item: item[0])
    return files


def main():
    if len(sys.argv) != 4:
        print(f"Usage: {sys.argv[0]} <app_root> <cert_dir> <out_wgt>", file=sys.stderr)
        sys.exit(1)

    app_root, cert_dir, out_wgt = sys.argv[1], sys.argv[2], sys.argv[3]
    with open(os.path.join(cert_dir, "password.txt")) as f:
        password = f.read().strip()

    author_key, author_chain = _load_p12(os.path.join(cert_dir, "author.p12"), password)
    dist_key, dist_chain = _load_p12(os.path.join(cert_dir, "distributor.p12"), password)

    files = collect_app_files(app_root)
    author = _signature("AuthorSignature", files, author_key, author_chain)
    dist = _signature(
        "DistributorSignature",
        [("author-signature.xml", author), *files],
        dist_key,
        dist_chain,
    )

    os.makedirs(os.path.dirname(os.path.abspath(out_wgt)), exist_ok=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("author-signature.xml", author)
        z.writestr("signature1.xml", dist)
        for name, data in files:
            z.writestr(name, data)

    with open(out_wgt, "wb") as f:
        f.write(buf.getvalue())

    print(f"Signed {out_wgt} ({os.path.getsize(out_wgt) // 1024} KB, {len(files)} files)")


if __name__ == "__main__":
    main()
