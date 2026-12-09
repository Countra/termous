import { cloudPasswordByteLimits } from '#entities/cloud'

const publicKey = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAt16hcZ0ZjJbRRkMue89sC_U5uM2_wTi8iEwuvgVAiV-DUHUwwyVOLxGjmGjckjRCtbA3bo-mafzgMhDJRj5Y-N9lOifTYvoLaQn094ufT6tkndTEcd9jFmBp-EyC--X02_NgfTke9kRNBKocSeUjjB5OVyChSnA0pBkXc7KmRYljrqFffX6fD5knuSC69iWU6u0ZjQVjTOvPf9Rn81HPwouswAsX_sbE5FGLAA8VQhfljtEvY8cV2QNfjEvljl87wgmOlpuxvqanQ02NemT58dZ-0i8aUUAGHAUEjH0bo46h_kErMdPHnra3xUvwx1xDk9dXmIO3WdQ1bUiLi0u7KNFTRgCZ5leCz3ZBGKzKblmB3cTCKEyt3B_6WTmn7KpsEAGnjN5rxWWHqdjVrp4g4W1uEN2QLZBG_rgzmW9gpvo9n7xNbYmsXO--LxDSb5n6_8qK0sGZKt12Ejl-Zso5rhmc4eWZyhuBXMSU3z4rwese4wx4pPer-cV1SaT3EHwVAgMBAAE'

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
}

function encode(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function encryptPassword(password: string, getChallenge: () => Promise<unknown>) {
  const bytes = new TextEncoder().encode(password)
  try {
    if (!bytes.length || bytes.length > cloudPasswordByteLimits.max) throw new Error('password_submission_invalid')
    let key: CryptoKey
    try {
      key = await globalThis.crypto.subtle.importKey('spki', decode(publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
    } catch {
      throw new Error('password_encryption_unavailable')
    }
    const response = await getChallenge() as { challenge?: unknown } | null
    if (typeof response?.challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(response.challenge)) {
      throw new Error('password_encryption_unavailable')
    }
    const nonce = decode(response.challenge)
    if (nonce.length !== 32 || encode(nonce) !== response.challenge) {
      throw new Error('password_encryption_unavailable')
    }
    const payload = new Uint8Array(nonce.length + bytes.length)
    payload.set(nonce)
    payload.set(bytes, nonce.length)
    let cipher: ArrayBuffer
    try {
      cipher = await globalThis.crypto.subtle.encrypt('RSA-OAEP', key, payload)
    } catch {
      throw new Error('password_encryption_unavailable')
    } finally {
      payload.fill(0)
    }
    return encode(new Uint8Array(cipher))
  } finally {
    bytes.fill(0)
  }
}
