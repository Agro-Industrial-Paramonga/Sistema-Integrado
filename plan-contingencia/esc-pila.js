/* ============================================================
   PILA ÚNICA DE ESC
   Cada ventana que se abre apila su propio «volver». Escape
   deshace solo el último nivel: si hay una foto sobre un panel,
   cierra la foto; el siguiente Escape cierra el panel.
   Las ventanas que se cierran con su botón deben quitar su nivel
   llamando a la función que devuelve apilar().
   ============================================================ */
(function () {
    if (window.ESC && typeof window.ESC.apilar === 'function') return;

    const pila = [];
    let escuchando = false;

    function esEscape(ev) {
        return ev.key === 'Escape' || ev.key === 'Esc' || ev.keyCode === 27;
    }

    /* En captura: corre antes que cualquier otro listener y evita
       que un ESC cierre dos ventanas a la vez. */
    function atender(ev) {
        if (!esEscape(ev)) return;
        if (!pila.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        const nivel = pila.pop();
        try {
            nivel.fn();
        } catch (e) {
            console.error('ESC:', e);
        }
    }

    function activar() {
        if (escuchando) return;
        document.addEventListener('keydown', atender, true);
        escuchando = true;
    }

    window.ESC = {
        /* Apila un «volver». Devuelve la función para quitarlo. */
        apilar(fn) {
            if (typeof fn !== 'function') return function () {};
            pila.push({ fn: fn });
            activar();
            let vivo = true;
            return function quitar() {
                if (!vivo) return;
                vivo = false;
                for (let i = pila.length - 1; i >= 0; i--) {
                    if (pila[i].fn === fn) {
                        pila.splice(i, 1);
                        break;
                    }
                }
            };
        },

        /* Sustituye el «volver» del nivel de arriba (misma ventana,
           otro paso). Útil cuando la ventana ya estaba apilada. */
        cambiar(fn) {
            if (typeof fn !== 'function' || !pila.length) return;
            pila[pila.length - 1].fn = fn;
        },

        cuantos() {
            return pila.length;
        }
    };
})();
