// Passkeys in the browser, for the sign-in page (worker/email-signin.js) and Site tools > Your sign-in (/admin/passkeys/).
// The Worker (worker/passkeys.js) makes the options and checks the answers; this only turns them into the browser's
// WebAuthn calls and back into JSON. No library. window.voadPasskey: supported(), autofill(), get(), create(), deviceName().
(() => {
  const PKC = window.PublicKeyCredential;
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const bytes = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s).length / 4) * 4, '=')), (c) => c.charCodeAt(0));
  const ids = (list) => (list ?? []).map((c) => ({ ...c, id: bytes(c.id) }));
  // Newer browsers read the JSON themselves; older ones need the binary parts decoded.
  const creation = (o) => (PKC.parseCreationOptionsFromJSON ? PKC.parseCreationOptionsFromJSON(o)
    : { ...o, challenge: bytes(o.challenge), user: { ...o.user, id: bytes(o.user.id) }, excludeCredentials: ids(o.excludeCredentials) });
  const request = (o) => (PKC.parseRequestOptionsFromJSON ? PKC.parseRequestOptionsFromJSON(o)
    : { ...o, challenge: bytes(o.challenge), allowCredentials: ids(o.allowCredentials) });

  function toJSON(cred) {
    if (typeof cred.toJSON === 'function') {
      try { return cred.toJSON(); } catch (e) { console.warn('Passkey: toJSON failed, building the answer by hand', e); }
    }
    const r = cred.response;
    const out = {
      id: cred.id, rawId: b64u(cred.rawId), type: cred.type, authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
      clientExtensionResults: cred.getClientExtensionResults?.() ?? {}, response: { clientDataJSON: b64u(r.clientDataJSON) },
    };
    if (r.attestationObject) {
      out.response.attestationObject = b64u(r.attestationObject);
      out.response.transports = r.getTransports?.() ?? [];
    } else {
      out.response.authenticatorData = b64u(r.authenticatorData);
      out.response.signature = b64u(r.signature);
      if (r.userHandle) out.response.userHandle = b64u(r.userHandle);
    }
    return out;
  }

  window.voadPasskey = {
    supported: () => Boolean(PKC && navigator.credentials?.get && navigator.credentials?.create),
    /** True where the browser can list passkeys under the email box (an input with autocomplete "... webauthn"). */
    autofill: async () => {
      try { return Boolean(PKC?.isConditionalMediationAvailable && await PKC.isConditionalMediationAvailable()); } catch { return false; }
    },
    get: async (options, { conditional = false, signal } = {}) => toJSON(await navigator.credentials.get({
      publicKey: request(options), signal, ...(conditional ? { mediation: 'conditional' } : {}),
    })),
    create: async (options) => toJSON(await navigator.credentials.create({ publicKey: creation(options) })),
    /** A first name for a new passkey, such as "Windows (Edge)"; the editor can rename it. */
    deviceName() {
      const ua = navigator.userAgent;
      const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'Chromebook'
        : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'This device';
      const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
      return browser ? `${os} (${browser})` : os;
    },
  };
})();
