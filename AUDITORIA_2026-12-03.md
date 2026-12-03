# Revisión del proyecto — 3 de diciembre de 2026

Revisión independiente de la copia de trabajo actual (`master`, HEAD `5462e52`) **incluyendo los 4 archivos con cambios sin commitear**. Se revisaron 34 archivos JS (~1.6 MB), 13 hojas CSS, `index.html`, reglas de Firestore/Storage, Cloud Functions y configuración de despliegue.

## Alcance y método

- Revisión **estática**, en paralelo y con ámbitos disjuntos: Interlogic, módulos operativos, seguridad/backend, dashboard/UI/rendimiento. Cada hallazgo fue **reabierto y confirmado** en el código por quien consolida; los no confirmables se marcan como duda.
- `node verify.js` → **OK: sin errores** (34 archivos). El árbol no está commiteado: `index.html`, `dashboard.js`, `deliveries.js`, `interlogic/crud.js`.
- No se modificó código, no se commiteó, no se desplegó. No se leyó `.env` ni `opencode.json`.
- Limitación: no se ejecutó la app ni el emulador; los hallazgos de comportamiento se deducen de la lectura del código y las reglas (ver "Dudas").

## Veredicto

La base es sólida: el arranque, el orden de carga, el registro de módulos, el manejo de `signedAmount` en tabla/dashboard y la limpieza de listeners están bien. Pero hay **tres defectos que corrompen datos o comprometen cuentas** y una **desalineación entre permisos de UI y reglas del servidor** que conviene cerrar antes de seguir añadiendo funciones.

Los cambios sin commitear son funcionalmente correctos y pasan `verify.js`, pero **dos de ellos no deberían commitearse tal cual** (resumen del gráfico congelado en tema oscuro y cámara que puede perder la foto en silencio). Ver sección 5.

## Resumen de hallazgos

| ID | Sev | Hallazgo | Ubicación |
|---|---|---|---|
| C1 | Crítico | Borrar una NC ya anulada revierte el saldo del CCF **dos veces** | `crud.js:1461-1469` |
| C2 | Crítico | XSS almacenado vía columna "Cajas" importada de Excel | `crud.js:518`, `excel.js:313/477` |
| C3 | Crítico | Un usuario "eliminado" puede volver a entrar (incluso admin) | `functions/index.js:242`, `users.js:447-456` |
| A1 | Alto | Login directo por email esquiva el límite de intentos y `registry.active` | `auth.js:134` |
| A2 | Alto | `readOnly` no se aplica en el servidor en ~14 colecciones | `firestore.rules:34-36, 83-88, 103-108` |
| A3 | Alto | `compras` no está en `ALLOWED_MODULES`; crear usuario solo con ese módulo le da **todos** | `functions/index.js:49`, `access.js:38` |
| A4 | Alto | `problemas.js` consulta `interlogic` sin filtro de `entrega` → permiso denegado a usuarios con alcance | `problemas.js:570` |
| A5 | Alto | Rutas móviles de deliveries/clientes escriben sin comprobar permisos | `deliveries.js:1338-1460`, `clientes.js:864,960` |
| M1 | Medio | Borrar una NC no filtra anulados → doble reversión (misma raíz que C1) | `crud.js:1359` |
| M2 | Medio | NC con monto negativo invierte el delta del CCF | `crud.js:907, 991` |
| M3 | Medio | `_applyNcDelta` falla en silencio si el CCF no existe | `crud.js:36-37, 1426` |
| M4 | Medio | `_clientSearchCache` se envenena con `[]` y no expira (nuevo, sin commitear) | `crud.js:129-136` |
| M5 | Medio | El match difuso de cliente puede devolver el cliente equivocado (nuevo) | `crud.js:104-115` |
| M6 | Medio | Lectura redundante de 2000 clientes por guardado (nuevo) | `crud.js:131` |
| M7 | Medio | "Suma visible" del filtro de cliente suma `venta` sin signo (NC/anulados) | `filters.js:576, 587` |
| M8 | Medio | Fecha ISO de texto en importación se guarda un día antes | `excel.js:346-359` |
| M9 | Medio | `manageMetas` solo se valida en el cliente; `config/dashboard` abierto a editores | `firestore.rules:129` |
| M10 | Medio | `exportData` ignorado en entregas/clientes/ivette | `entregas.js:55-57` |
| M11 | Medio | Cámara: preview sin adjunto, sin aviso (nuevo) | `deliveries.js:180-192, 917-933` |
| M12 | Medio | Resumen de tendencia no reacciona al cambio de tema (nuevo) | `dashboard.js:1247, 1819-1822` |
| M13 | Medio | Gráfico de tendencia puede quedar vacío para siempre (race) | `dashboard.js:1185, 1784` |
| M14 | Medio | Doble envío en 4 modales de Flota | `maintenance.js:143`, `orders.js:152`, `vehicles.js:276,426` |
| M15 | Medio | Migración automática de `departamento/zona` escribe al cargar, sin permiso | `clientes.js:176-194` |

---

## 1. Críticos

### C1 — Borrar una NC ya anulada revierte el saldo del CCF dos veces

`deleteSelectedRecords()` revierte el efecto de **toda** NC seleccionada:

```js
const ncRecords = this.records.filter(r => this.selectedRecords.has(r.id) && r.doc === 'NC');
...
deltas[rec.ncInterlogicId] = (deltas[rec.ncInterlogicId] || 0) - toCents(rec.venta);   // :1469
```

No comprueba `rec.anulado`. Cuando se anuló esa NC, `updateSelectedStatus` **ya** revirtió su delta (`crud.js:1411-1412` filtra `record.anulado !== anular`, así que la anulación sí está protegida). Pero `_isOperationallyLocked()` (`:1359-1361`) no considera `anulado`, de modo que la NC anulada sigue siendo borrable: al borrarla se vuelve a restar el crédito.

**Impacto:** `montoCobrado`, `montoPendiente` y `estadoCobro` del CCF quedan falsos, en silencio, con toast de "eliminado(s) exitosamente" (`crud.js:1485`). Es dinero.
**Corrección:** filtrar `r.anulado !== true` en `ncRecords` (o bloquear el borrado de anulados); verificar en un registro de prueba.

### C2 — XSS almacenado vía columna "Cajas" (`cobrador`) importada de Excel

La columna `cobrador` se importa como **texto libre**, no como número:

```js
const numberKeys = ['venta', 'bultos', 'total', 'costoEnvio', 'costoPorcentaje'];  // excel.js:313
...
else record[column.key] = String(raw || '').trim();                               // excel.js:477
```

y se escribe tal cual (`...record`, `excel.js:573`). El formulario de edición la interpola **sin escapar** dentro de `modal.innerHTML` (`crud.js:364`):

```js
<input type="number" id="il-cobrador" value="${sourceRecord ? (sourceRecord.cobrador || '') : (record ? record.cobrador || '' : '')}">  // crud.js:518
```

Un valor `"><img src=x onerror=...>` sale del atributo y se ejecuta al abrir "Editar". Los campos vecinos (`cliente`, `direccion`, `encargado`) sí usan `sanitizeHTML`; este se quedó fuera.
**Impacto:** XSS almacenado con la sesión de quien abra el registro (admin/editor). Requiere que el valor entre por importación de Excel (o por datos históricos), pero la importación es una vía realista.
**Corrección:** `sanitizeHTML(...).replace(/"/g,'&quot;')` como en las líneas 505/511, y añadir `cobrador` a `numberKeys` si el campo siempre es numérico.

### C3 — Un usuario eliminado puede recuperar el acceso (incluso admin)

`deleteManagedUser` **solo** borra la cuenta de Auth:

```js
await auth.deleteUser(targetUid);   // functions/index.js:242
```

`users/{uid}` y `user_registry/{username}` se borran después **desde el navegador** (`users.js:447-456`), y cualquier fallo se traga (`users.js:442-444`). Como `authenticateUsername` recrea lo que falte:

```js
authUser = await auth.createUser({ email, password, displayName, disabled: false });  // :178
const storedRole = existingProfile?.role || registry.role;                            // :163
await userRef.set({ uid, email, username, displayName, role, ... }, { merge: true }); // :186
```

si la limpieza se interrumpe (pestaña cerrada, red), el "eliminado" vuelve a entrar con su rol anterior —admin incluido— y la función le reconstruye el perfil.
**Corrección:** que la Cloud Function borre también `users/{uid}` y `user_registry/{username}` (o marque `active:false` antes de tocar Auth) y que el cliente no sea el responsable de la revocación.

---

## 2. Altos

### A1 — Login directo por email: sin límite de intentos

`auth.js:134` acepta cualquier entrada con `@` y va directo al SDK:

```js
if (username.includes('@')) { await firebase.auth().signInWithEmailAndPassword(username, password); return; }
```

Eso esquiva `authenticateUsername`, y con él: el límite de 8 intentos/15 min (`functions/index.js:12`), la comprobación `registry.active` (`:123`) y la validación de longitud. Como el proveedor Email/Password está habilitado (la función crea usuarios con contraseña), `usuario@dalse.local` + contraseña entra por esta vía. `users/{uid}.active === false` sí se detecta después (`auth.js:171-175`), pero la contraseña se puede probar sin freno.
**Corrección:** eliminar esa rama (el login es por usuario) o someterla al mismo rate-limit en servidor.

### A2 — `readOnly` no se aplica en el servidor

`canWrite()` solo exige rol (`firestore.rules:34-36`). Solo `interlogic` y `ordenesCompra` añaden `&& !isReadOnly()` (`:93-99`, `:113-114`). En el resto, un editor con la casilla "Solo lectura" (`users.js:336`) puede escribir con el SDK desde cualquier colección: `clientes`, `deliveries`, `notasCredito`, `problemas`, `asistencia`, `kpiEvaluations`, `tarimas_walmart`, `ivette_movimientos`, `rutas`, `rutaEntregas`, `vehiculos`, `mantenimientos`, `ordenesTrabajo`, `proveedores` y `config/dashboard|counters`. La UI le oculta botones (`access.js:57-58`), pero la regla es la frontera real.
**Corrección:** incorporar `!isReadOnly()` a `canWrite()` (una línea) — decisión de seguridad, requiere aprobación explícita por tocar reglas.

### A3 — `compras` fuera de `ALLOWED_MODULES`: crear usuario con solo ese módulo le da todos

```js
const ALLOWED_MODULES = ['dashboard','interlogic','entregas','tarimas','ivette','problemas','clientes','flota','deliveries','kpi','asistencia','settings','users'];  // functions/index.js:49
```

No incluye `compras`, que sí está en `AccessControl.modules` (`access.js:10`) y se ofrece en el alta (`users.js:616-624`). `sanitizePrivileges` lo descarta (`:55`) y, si era el único marcado, queda `modules: []`. Y `access.js:38` interpreta un array vacío como "sin restricción":

```js
if (Array.isArray(priv.modules) && priv.modules.length && !priv.modules.includes(moduleName)) return 'hidden';
```

**Impacto:** un usuario creado para ver solo Órdenes de Compra **ve todos los módulos** (rol `user`, lectura). Si se marcó junto a otros, compras desaparece en silencio. Nota: editar accesos después (`users.js:362-373`, escritura directa) sí guarda `compras`, así que alta y edición son inconsistentes.
**Corrección:** añadir `'compras'` a `ALLOWED_MODULES` y tratar `modules: []` explícitamente como "ninguno" en `access.js`.

### A4 — `problemas.js` sin filtro de alcance: permiso denegado

```js
let snapshot = await db.collection('interlogic').orderBy('createdAt','desc').limit(500).get();  // problemas.js:570
```

Las reglas exigen `inEntregaScope(resource.data)` (`firestore.rules:92`), y una consulta sin `where('entrega','in',scope)` no es demostrable → `permission-denied`. El resto de consultas a `interlogic` sí filtran (`crud.js:16-19`, `entregas.js:211-217`, `dashboard.js:499-502`).
**Impacto:** para todo usuario con `entregaScope` no vacío, el selector de facturas de Problemas falla con "Error al cargar facturas".
**Corrección:** aplicar el mismo patrón de `_scopeQuery` en `loadInterlogicRecords()`.

### A5 — Rutas móviles escriben sin comprobar permisos

El render de escritorio de `deliveries` valida `canCreate` (`deliveries.js:152`), pero `renderMobile()` pinta siempre "➕ Nueva Entrega" (`:1344`) y `showMobileForm()` hace `add`/`update` sin consultar `window.permissions` (`:1443-1449`). Igual en `clientes.js:864` / `960-1002`. Combinado con A2, un editor "solo lectura" **escribe de verdad** desde el móvil.
**Corrección:** gatear el botón/formulario con `window.permissions.canCreate/canEdit` en la ruta móvil, y cerrar A2.

---

## 3. Medios (detalle abreviado)

- **M1** — La raíz de C1: `_isOperationallyLocked` (`crud.js:1359`) no incluye `anulado`, por eso el borrado de anulados es posible.
- **M2** — `il-venta` no exige `> 0` (`crud.js:907`) y se usa como delta (`:991`). Un monto negativo en una NC **reduce** `montoCobrado` del CCF (aumenta la deuda) y además invierte el signo en los totales.
- **M3** — `_applyNcDelta` devuelve `false` si el CCF no existe (`crud.js:36-37`) y los llamadores ignoran el retorno (`:1426`, `:1475`, `:991`): se anuncia "reactivado correctamente" sin mover el saldo.
- **M4** — (nuevo) `catch (e) { Interlogic._clientSearchCache = []; }` (`crud.js:134`): `[]` es truthy, así que un fallo transitorio deja la búsqueda sin cache toda la sesión; solo se invalida al guardar/importar/no encontrar (`:155`, `:1112`, `excel.js:605`), no al editar el cliente en Clientes.
- **M5** — (nuevo) `findLoose` acepta subcadenas en ambos sentidos (`crud.js:107`) y devuelve el único hit (`:109`): buscar "Maria Jose" puede mostrar la observación de entrega de "Maria". Es solo visual (`_setClientObservation`), pero induce a error operativo.
- **M6** — (nuevo) `loadCache()` hace `orderBy('nombre').limit(2000)` (`crud.js:131`) que casi nunca aporta (ya se buscó en `Clientes.records`, hasta 3000). Es una lectura de 2000 documentos por cada invalidación y por cliente no encontrado; además, si el autocompletado llenó el cache con 500 (`:829`), `_findClientByName` reutiliza esos 500 y no encuentra al resto.
- **M7** — `filters.js:576` y `:587` suman `Number(r.venta)` sin `signedAmount`: en el popup de filtro de cliente las NC suman positivo y los anulados suman. Rompe la regla de oro de AGENTS.md ("Suma visible" deja de cuadrar con los totales).
- **M8** — `toFirebaseDate` hace `new Date('2025-01-15')` para fechas de texto (`excel.js:354-355`), que en America/El_Salvador es el 14 a las 18:00; como los filtros comparan por día local (`filters.js:366-370`), el registro importado aparece el día anterior. Con fechas seriales de Excel o `Date` no ocurre.
- **M9** — `manageMetas` solo se comprueba en el cliente (`dashboard.js:1064`), pero las reglas dejan a cualquier editor escribir `config/dashboard` (`firestore.rules:129`), donde viven metas y comisiones.
- **M10** — `exportData` se respeta en interlogic y dashboard, no en entregas (`:55-57`, sin ninguna comprobación en el archivo), clientes ni ivette.
- **M11** — (nuevo) Cámara de deliveries: `try { const dt = new DataTransfer(); dt.items.add(file); newImageInput.files = dt.files; } catch (err) { }` (`deliveries.js:184-188`, igual en `:922-926`). Si el constructor no existe (Safari/iOS < 14.1, WebViews viejas) o el setter se ignora, **no pasa nada visible**: el preview se pinta con el archivo de la cámara (`:190`, no con `delivery-image.files[0]`) y el submit solo lee ese input (`:349`), así que guarda sin imagen y sin aviso; `cameraInput.value = ''` (`:191`) borra la única copia. En edición además se fuerza `delete-image-flag='false'` (`:927`) aunque no se haya adjuntado nada → se conserva la foto vieja mientras el usuario cree que la reemplazó.
- **M12** — (nuevo) El resumen "Mejor mes / Δ%" calcula su color inline una sola vez (`dashboard.js:1247`) y el `MutationObserver` del tema solo llama a `applyChartTheme()`, que no toca `#dash-trend-summary` (`:1819-1822`, `:1459-1484`). Al pasar a oscuro con la pestaña abierta, el texto queda casi negro sobre tarjeta oscura hasta recargar.
- **M13** — (nuevo) Si se abre "Tendencia" mientras `initCharts()` aún espera `ensureLib('apexcharts')`, `_loadMonthlyTrend` corre sin `charts.trend`, marca `_trendKey` (`:1185`) y pinta solo la tabla; cuando el chart se crea con `series: []` (`:1784`), el `_scheduleRender` posterior vuelve a caer en el early-return. El gráfico queda vacío hasta cambiar de rango. Ventana: ~1 s de carga del CDN.
- **M14** — Cuatro formularios de Flota hacen `await ...add()` sin deshabilitar el botón ni usar flag (`maintenance.js:143-180`, `orders.js:152`, `vehicles.js:276`, `vehicles.js:426`): doble clic = registro duplicado.
- **M15** — `clientes.js:176-194` escribe `{departamento, zona}` en background al cargar el módulo, sin comprobar `canEdit`, con `.catch(() => {})`: para un lector son escrituras denegadas silenciosas y para un editor "solo lectura" es una modificación de datos que no pidió.

## 4. Bajos

- `deliveries` móvil no tiene input de imagen ni cámara: la feature nueva solo existe en la ruta de escritorio, donde `capture="environment"` se ignora (el móvil usa `renderMobile()`, `deliveries.js:22-27`).
- Restos inertes del gráfico de líneas en el nuevo de barras: `markers` (`dashboard.js:1775`), `stroke:{show:false}` (`:1774`), `offsetY:-22` duplicando `dataLabels.position:'top'` (`:1771-1772`).
- Eje Y del chart formatea negativos como `$-500` (`dashboard.js:1777`) mientras `_moneyFull` usa `-$`.
- Barras redondeadas (`Math.round`) vs total exacto del header (`:1237-1238`): la suma visual puede no cuadrar.
- `dashboard_mobile_fix.css:685` fuerza `.dash-chart-body { height:250px !important }` frente al nuevo `chart.height:300` en móvil (`dashboard.js:1782`) → 50 px de desborde.
- CSS muerto: `.dash-trend-wrap` (`styles.css:9659`) ya no se usa.
- `confirm()` nativo en `tarimas.js:658` e `ivette.js:1305`, el resto usa `showConfirm`.
- `problemas.js:291` gatea "Editar" con `canCreate` (hoy equivalente, latente si se separan).
- `crud.js:1030` y `:2157` leen `data.anulado` en la edición de NC, pero `data` nunca lo incluye (condición muerta, hoy inalcanzable).
- Fallback de búsqueda con `raw.toLowerCase()` (`crud.js:141`) en vez de `_normalizeClientName`: "José  Pérez" no matchea; los `catch (e) {}` de `:143` y `:147` lo ocultan.
- `filters.js:103-115` registra el handler en un `setTimeout(…,0)` y `_excelDetachGlobalHandlers` corre antes: queda un listener por popup.
- `storage.rules` acepta `contentType == null` a propósito (HEIC/iOS, documentado en el propio archivo); un editor podría subir contenido no-imagen. Riesgo aceptado, conviene saberlo.
- Las Functions devuelven `error.message` interno al cliente (`functions/index.js:213, 245, 309`).
- `firebase.json` no define `headers` (sin CSP/X-Frame-Options/HSTS).
- `.gitignore:32` dice que `public/js/api-config.js` se excluye "de git y de firebase", pero `firebase.json` no lo ignora: si el archivo reaparece, se despliega.
- `<title>` y `<meta description>` de `index.html:7-8` siguen diciendo "Sistema de Entrega de Muebles" (la app tiene 14 módulos).
- `verify.js` no valida `functions/index.js` (es un paquete aparte que también se despliega); hoy `node --check` manual pasa.
- `dashboard.js` no resetea `_trendRaw`/`_trendMonths` en `destroy()` (retiene los docs de 6 meses en memoria) — menor, se reutilizan.

---

## 5. Revisión de los cambios sin commitear

Los 4 archivos son de tres features distintas; recomiendo **commits separados** (`fix(dashboard)`, `feat(deliveries)`, `fix(interlogic)`) según el historial del repo.

### `public/index.html` — correcto ✅
Bumps coherentes con lo modificado: `dashboard.js?71→72`, `deliveries.js?21→22`, `crud.js?41→44` (el salto 41→44 es válido; hubo bumps intermedios). Orden de carga y `defer` intactos; `verify.js` valida assets y bump.

### `public/js/dashboard.js` — gráfico de tendencia de línea a barras
Coherente en lo principal: una sola serie, `colors:['#4F46E5']`, `legend:{show:false}`, `fill:'solid'`, `stroke` desactivado, `responsive` con altura 300, y la nueva rama `k === 'trend'` en `applyChartTheme` (`:1474`) cubre el cambio de tema del propio chart. `_trendKey` se resetea cuando el panel de tendencia está oculto (`:872-874`) y en `subscribeToData` (`:508-509`), así que el resumen no se pierde al navegar por pestañas.
**Pendiente antes de commitear:** M12 (resumen congelado en oscuro) y M13 (chart vacío por race). Ambas son de la nueva sección `dash-trend-summary`/`_renderTrend`; el resto son cosméticos (sección 4).

### `public/js/deliveries.js` — botón "Tomar foto"
El patrón `input capture` + `DataTransfer` es el habitual, pero tiene dos problemas de fondo:
1. **M11**: fallo silencioso del adjunto (preview sí, archivo no).
2. **Ruta equivocada**: `capture` solo tiene efecto en móvil, y el móvil usa `renderMobile()`, que no tiene el input. En escritorio el botón abre un selector de archivos normal. La feature casi no aporta donde se añadió.
**Recomendación:** guardar el archivo en `this._pendingImage` y leer de ahí en el submit (como hace `compras.js:603-607`), o añadir la cámara al formulario móvil, que es donde tiene sentido.

### `public/js/interlogic/crud.js` — búsqueda de cliente / observación
La intención es buena (buscar también en el cache y en Firestore) pero el resultado añade coste y ruido:
- M4 (cache envenenado), M5 (match difuso), M6 (2000 lecturas), B (`nombreNorm` sin normalizar).
- Efecto secundario: `_showClientObservation` se llama al escribir en el input (`:842`, con debounce de 200 ms) y al abrir el formulario (`:585`); cada cliente no registrado dispara `Clientes.loadRecords()` + la lectura de 2000 documentos.
**Veredicto:** no corrompe datos (todo es display), pero conviene simplificar: usar solo `Clientes.records` (3 000, cache de 5 min) y, si no aparece, una única consulta exacta por `nombreNorm` normalizado.

---

## 6. Lo que está bien (verificado, para no tocarlo)

- `verify.js` pasa y cubre sintaxis, colisiones de globales, assets, módulos y bump. El arranque respeta `init.js`/`auth.js` sin `defer`, el resto con `defer`, y el anti-flash sigue inline en el `<head>` antes de las hojas de estilo.
- El manejo de dinero en tabla y dashboard usa `signedAmount()` (NC negativo, anulados 0) y `toCents/fromCents`; los totales de `entregas`/`interlogic` filtran anulados correctamente.
- La tabla de Interlogic usa delegación en `contentArea` y `cleanup` cancela listener, `AbortController` y el handler global (`index.js:22-45`).
- `Dashboard.destroy()` es completo: `unsubscribe`, `MutationObserver`, `ResizeObserver`, listeners de `resize`/`orientationchange`, `charts.destroy()`. No acumula listeners al re-renderizar.
- No se encontró XSS en los puntos calientes de los módulos operativos (`problemas` imágenes, `entregas`, `clientes`, `deliveries`): usan `sanitizeHTML`. La excepción es C2.
- `clientes`, `entregas`, `flota`, `kpi`, `asistencia` no usan `onSnapshot` sin cleanup y escapan datos de Firestore.
- Reglas: no hay `allow write: if request.auth != null` suelto; `users/{uid}` y `user_registry` son admin-only (cierra la escalada de rol vía perfil); `login_attempt_limits` es deny-all; `username` se valida con regex antes de usarse como id de documento.
- No hay secretos en el repo; `.env` está ignorado y fuera de `public/`.
- El bump de versiones y el patrón `ensureLib()` para CDN se respetan.

## 7. Plan de corrección recomendado

1. **C1** (una condición) y **M2/M3** — dinero. Probar con una NC sobre un CCF de prueba.
2. **C2** — una línea de `sanitizeHTML` en `crud.js:518`.
3. **C3** — mover el borrado de perfil/registro a la Cloud Function.
4. **A2** — `!isReadOnly()` en `canWrite()` y **A5** — gate en rutas móviles.
5. **A1** — quitar el atajo de login por email.
6. **A3** — añadir `compras` a `ALLOWED_MODULES`; **A4** — scope en Problemas.
7. **M12/M13** — antes de commitear `dashboard.js`; **M11** — antes de commitear `deliveries.js`.
8. Medios restantes y, al final, la lista de bajos.

Los puntos 4, 6 y 7 tocaron reglas de Firestore o `functions/`: AGENTS.md exige aprobación explícita antes de modificarlos.

## 8. Estado tras la corrección (mismo 3 de diciembre de 2026)

Se corrigieron **todos los hallazgos** de las secciones 1 a 5 con diffs mínimos, sin reformatear y sin añadir comentarios. Verificación: `node verify.js --strict` → **OK, sin errores ni avisos**. No hay commit ni deploy.

| ID | Estado | Corrección aplicada |
|---|---|---|
| C1 | ✅ | `crud.js` excluye NC anuladas del borrado masivo |
| C2 | ✅ | `cobrador` escapado con `sanitizeHTML` + comillas en el formulario |
| C3 | ✅ | `deleteManagedUser` borra `users/{uid}` y `user_registry` antes de la cuenta de Auth |
| A1 | ✅ | Login unificado por el callable; `authenticateUsername` resuelve también por email (`internalEmail`, `@dalse.local`, `users.email → uid`) y mantiene el rate-limit |
| A2 | ✅ | `canWrite()` = `isAdmin() \|\| (isEditor() && !isReadOnly())` |
| A3 | ✅ | `compras` añadido a `ALLOWED_MODULES` |
| A4 | ✅ | `problemas.js` filtra por `entregaScope` y ordena en memoria |
| A5 | ✅ | Gates de `canCreate`/`canEdit` en las rutas móviles de deliveries y clientes |
| M1–M8 | ✅ | Doble reversión, monto NC ≤ 0, retorno de `_applyNcDelta` (los 9 call sites), cache envenenado y lectura de 2000 docs eliminados, match difuso acotado, "Suma visible" con `signedAmount`, fecha ISO a mediodía local |
| M9 | ✅ | `config/dashboard` exige `manageMetas` (por defecto `true`, igual que la UI) |
| M10 | ✅ | `exportData` respetado en entregas, clientes e ivette |
| M11 | ✅ | Archivo pendiente en cámara + subida de imagen en el formulario móvil de deliveries |
| M12–M15 | ✅ | Repintado del resumen por tema, race del chart, guards de doble submit en Flota, migración de clientes solo con `canEdit` |
| Bajos | ✅ | Restos del chart, negativos `-$500` (4 formatters), redondeo, CSS 250→300, CSS muerto, `confirm()` nativo (tarimas, ivette, problemas y asistencia: no queda ninguno en `public/js`), `canEdit` en Problemas, condición muerta, normalización de espacios, listener de filtros, mensajes de error internos, headers, `api-config.js` ignorado, `<title>`, check de Functions en `verify.js`, limpieza en `destroy()` |

### Pendiente de decisión del usuario (2 puntos, deliberadamente sin tocar)

1. **`storage.rules` acepta `contentType == null`** (HEIC/iOS). Endurecerlo a `image/*` estricto podría impedir subir fotos desde iPhone, que es el dispositivo principal del negocio. Se mantiene el criterio documentado en el propio archivo.
2. **A1 residual (Console, fuera del repo):** mientras el proveedor **Email/Password siga habilitado en Firebase Auth**, cualquiera puede llamar a `signInWithEmailAndPassword` con la API key web desde fuera de la app y saltarse el rate-limit. El cambio de código cierra la vía por la UI y la del callable; el cierre definitivo es deshabilitar ese proveedor en la consola (los usuarios seguirían entrando con su nombre de usuario vía custom token). Requiere ventana de mantenimiento y aviso a los usuarios.

### Orden de despliegue obligatorio

El frontend nuevo depende de las Functions nuevas para el login por email y para el borrado de usuarios. Desplegar **primero** `functions` y `firestore:rules`, y después `hosting`:

```bash
firebase deploy --only functions,firestore:rules
firebase deploy --only hosting
```

Si se publicara solo `hosting`, quien escriba su correo en el login vería "Usuario o contraseña incorrectos" hasta que las Functions suban (el login por nombre de usuario sigue funcionando igual).

## 9. Dudas y limitaciones

- No se ejecutó la app ni el emulador: A4, A5, C3 y M13 son deducciones de código/reglas; conviene reproducirlos en staging.
- No se pudo confirmar en dispositivo la lista exacta de navegadores donde el setter de `input.files` falla en silencio (M11); el riesgo es real en iOS < 14.1 y WebViews antiguas.
- No se pudo verificar con el SDK si el orden por Fecha (`filters.js:434-441`) compara `Timestamp` correctamente con `<`/`>` (duda del revisor de Interlogic, sin impacto si el SDK define `valueOf`).
- `storage.rules` acepta `contentType == null` de forma deliberada (HEIC/iOS) y documentada; no se reporta como defecto.