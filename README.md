# Sistema de logística con SAP CAP (Node.js) desplegado en SAP BTP

Servicio OData para una empresa de transporte, construido con el **SAP Cloud Application Programming Model (CAP)** en Node.js, con **SAP HANA Cloud** en producción y desplegado como **MTA en SAP BTP Cloud Foundry**.

> Laboratorio práctico realizado en diciembre de 2026 como preparación de la certificación **SAP Certified – Backend Developer – SAP Cloud Application Programming Model**, partiendo de la plantilla pública [`SAP-samples/btp-developer-training-exam`](https://github.com/SAP-samples/btp-developer-training-exam).

**Stack:** CAP 9.6 · Node.js · CDS · OData V4 · SQLite (local) · SAP HANA Cloud (HDI) · MTA Build Tool · Cloud Foundry · SAP Business Application Studio

---

## Qué hace

La base de datos guarda solo **datos en bruto** (envíos y sus paquetes). El **peso total** y la **tarifa de envío** no se almacenan: se calculan en cada lectura por OData.

| Envío | Cliente | Modo | Peso total | Tarifa | Cálculo |
|---|---|---|---|---|---|
| AA-123 | Alpha Corp | Aire (A) | 15.5 | 232.5 | (10 + 5.5) × 15 |
| BB-456 | Beta Ltd | Mar (S) | 100 | 500 | 100 × 5 |

Tarifas por kg: **Aire = 15 · Mar = 5 · Tren = 8**.

## Estructura

```
├── db/
│   ├── schema.cds                        # Modelo de datos
│   └── data/                             # Datos iniciales (CSV)
├── srv/
│   ├── logistics-service.cds             # Servicio OData en /logistics
│   └── logistics-service.js              # Lógica de los campos calculados
├── package.json                          # Perfiles: SQLite en local, HANA en producción
└── mta.yaml                              # Descriptor de despliegue en BTP
```

---

## Decisiones de diseño

### Modelo de datos ([`db/schema.cds`](db/schema.cds))

- **Tipo enumerado** `TransportMode` (`S`, `A`, `R`) para restringir los valores válidos.
- **Composición** `Shipments → Packages`: los paquetes pertenecen a su envío y comparten su ciclo de vida. Se enlaza mediante la asociación inversa `parent`.
- **Campos `virtual`** (`totalWeight`, `shippingFee`): se exponen en el servicio pero **no generan columnas** en la base de datos. Así se evita guardar datos derivados que podrían quedar desincronizados.

### Servicio ([`srv/logistics-service.cds`](srv/logistics-service.cds))

- Expuesto en la ruta `/logistics`.
- `Packages` es `@readonly`: solo se consulta, no se modifica desde fuera.

### Lógica ([`srv/logistics-service.js`](srv/logistics-service.js))

Un handler `after('READ')` sobre `Shipments` calcula los campos virtuales:

- **Funciona con y sin `$expand=packages`.** Si la petición ya trae los paquetes, los usa; si no, consulta los pesos en la base de datos. Así el resultado es el mismo en ambos casos.
- **Normaliza el resultado** a array, porque una lectura por clave devuelve un objeto y una lista devuelve un array.
- **Convierte con `Number()`** antes de sumar: en HANA los `Decimal` pueden llegar como texto, y sin conversión `10 + 5.5` daría `"105.5"`.

### Configuración por entorno ([`package.json`](package.json))

- En local: **SQLite en memoria**, para desarrollar y probar sin depender de la nube.
- Con el perfil `[production]`: **SAP HANA Cloud**.

### Despliegue ([`mta.yaml`](mta.yaml))

Generado con `cds add mta` y ajustado con un nombre de aplicación y una ruta fijos. Contiene:
- `-srv`: el servicio Node.js.
- `-db-deployer`: despliega las tablas en el contenedor HDI y se detiene (es una tarea de una sola ejecución).
- Recurso `hdi-shared` de SAP HANA Cloud.

---

## Resultado

**En local** (`cds watch`): el servicio carga los CSV, registra el handler y responde en `/logistics`.

![cds watch](capturas/01-cds-watch-servicio.jpg)

![OData en local](capturas/02-odata-local.jpg)

**Construcción del MTA** (`mbt build`):

![mbt build](capturas/03-mbt-build.jpg)

**Desplegado en BTP** (`cf apps`): el servicio arrancado (1/1) y el db-deployer detenido tras crear las tablas, que es lo esperado.

![cf apps](capturas/04-cf-apps.jpg)

**OData en BTP leyendo de SAP HANA Cloud**: mismos valores que en local.

![OData en BTP](capturas/05-odata-btp-hana.jpg)

---

## Cómo ejecutarlo

**En local:**

```bash
npm install
npx cds watch
# http://localhost:4004/logistics/Shipments
# http://localhost:4004/logistics/Shipments?$expand=packages
```

**En SAP BTP** (necesitas una subcuenta con Cloud Foundry y SAP HANA Cloud):

```bash
npm install                       # genera package-lock.json, que necesita mbt build
mbt build
cf login -a <endpoint-api-de-tu-subcuenta>
cf deploy mta_archives/c_cpe_template_1.0.0.mtar
cf apps
```

> La autenticación está desactivada (`auth: dummy`) porque es un laboratorio. En un entorno real se añadiría XSUAA con `cds add xsuaa`.

---

## Problemas encontrados y cómo los resolví

| Problema | Causa | Solución |
|---|---|---|
| `npm install` falla con `ERESOLVE` tras `cds add hana` | Las versiones nuevas de `@cap-js/hana` exigen una versión de `@sap/cds` más reciente | Fijar `@cap-js/hana` a `2.5.1`, compatible con `@sap/cds` 9.6.1 |
| `cds watch` falla con un error de *bindings* de `better-sqlite3` | El binario nativo no estaba compilado en el entorno | `npm rebuild better-sqlite3` |
| `totalWeight` vacío al leer sin `$expand` | El handler solo miraba `s.packages` | Consultar los paquetes en la base de datos cuando no vienen expandidos |
| `package.json` inválido tras editarlo | Faltaba la llave de cierre | Revisar llaves y comas; el editor lo marca en *Problems* |
| Errores al construir el MTA | Indentación incorrecta en el YAML | Espacios (nunca tabuladores) y bloques alineados correctamente |

**Limitación conocida:** los IDs de los datos de ejemplo (`AA-123`, `P1`…) no son UUID reales. CAP los acepta al cargar y listar, pero la lectura por clave (`/Shipments('AA-123')`) los rechaza. En datos reales se usarían UUID generados por CAP.

## Lo que aprendí

- **Modelado CDS:** tipos enumerados, composiciones con asociación inversa y campos virtuales.
- **Handlers de eventos en CAP:** dónde engancharse (`after READ`) y cómo hacerlo robusto ante distintas formas de petición.
- **Diferencias SQLite / HANA:** lo que funciona en local puede comportarse distinto en producción (tipos `Decimal`).
- **Perfiles de configuración** para separar desarrollo y producción sin tocar el código.
- **Despliegue MTA en Cloud Foundry:** módulos, recursos HDI, rutas y verificación con la CLI de `cf`.
- **Gestión de dependencias:** fijar versiones cuando una dependencia transitiva rompe la compatibilidad.
