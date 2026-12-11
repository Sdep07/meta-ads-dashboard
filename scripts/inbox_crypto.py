"""Sealed "inbox" for numbers pulled by the Claude scheduled task.

The task has no passwords. It encrypts what it pulled to a PUBLIC key (refresh/inbox_key.pub),
so only the GitHub Action can open it. The matching private key is not stored anywhere:
the Action derives it from the DASH_USER / DASH_PASSWORD secrets every time it runs.
Changing the dashboard password therefore also rotates this key (the Action publishes the new
public key on its next run).

Scheme: X25519 (ephemeral sender key) -> HKDF-SHA256 -> AES-256-GCM over gzipped JSON.
"""
import base64
import gzip
import hashlib
import json
import os

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

INFO = b"mars-inbox-v1"
_b64 = lambda b: base64.b64encode(b).decode()
_unb64 = base64.b64decode


def private_key(user, password):
    seed = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=INFO, iterations=250000).derive(
        f"{user.strip().lower()}:{password}".encode())
    return X25519PrivateKey.from_private_bytes(seed)


def public_b64(priv):
    return _b64(priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def key_id(pub_b64):
    return hashlib.sha256(_unb64(pub_b64)).hexdigest()[:12]


def _aes_key(shared):
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=INFO).derive(shared)


def seal(obj, pub_b64):
    pub = X25519PublicKey.from_public_bytes(_unb64(pub_b64))
    eph = X25519PrivateKey.generate()
    key = _aes_key(eph.exchange(pub))
    iv = os.urandom(12)
    raw = gzip.compress(json.dumps(obj, separators=(",", ":")).encode())
    epk = eph.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return {"v": 1, "kid": key_id(pub_b64), "epk": _b64(epk), "iv": _b64(iv), "ct": _b64(AESGCM(key).encrypt(iv, raw, None))}


def open_box(box, priv):
    epk = X25519PublicKey.from_public_bytes(_unb64(box["epk"]))
    key = _aes_key(priv.exchange(epk))
    return json.loads(gzip.decompress(AESGCM(key).decrypt(_unb64(box["iv"]), _unb64(box["ct"]), None)))
