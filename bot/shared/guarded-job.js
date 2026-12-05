// Tâche répétée protégée : une erreur (synchrone ou promesse rejetée) est notée par un code fixe
// au lieu d'arrêter le processus, et une exécution ne démarre jamais tant que la précédente
// n'est pas terminée (pas de double expiration ni de double message si Discord est lent).

/** Renvoie la fonction à passer à setInterval. `onError(code)` reçoit seulement le code fixe. */
export function guardedJob(code, fn, onError) {
  let running = false;
  const fail = () => { try { onError(code); } catch { /* le signalement ne doit jamais casser la tâche */ } };
  return function run() {
    if (running) return false;
    running = true;
    let result;
    try {
      result = fn();
    } catch {
      running = false;
      fail();
      return true;
    }
    if (result && typeof result.then === "function") {
      Promise.resolve(result).catch(fail).finally(() => { running = false; });
    } else {
      running = false;
    }
    return true;
  };
}
