const cds = require('@sap/cds');

// Tarifa por kg según el modo de transporte
const RATES = { A: 15, S: 5, R: 8 };

module.exports = class LogisticsService extends cds.ApplicationService {
  init() {
    const { Shipments, Packages } = this.entities;

    // Calcula los campos virtuales en cada lectura de Shipments
    this.after('READ', Shipments, async (results) => {
      const shipments = Array.isArray(results) ? results : [results];

      for (const s of shipments) {
        if (!s) continue;

        // Si la petición trae $expand=packages se usan esos datos;
        // si no, se consultan los pesos en la base de datos
        let pkgs = s.packages;
        if (!Array.isArray(pkgs)) {
          pkgs = await SELECT.from(Packages).columns('weight').where({ parent_ID: s.ID });
        }

        // Number(): en HANA los Decimal pueden llegar como texto
        const total = pkgs.reduce((sum, p) => sum + Number(p.weight || 0), 0);
        s.totalWeight = total;
        s.shippingFee = total * (RATES[s.mode] || 0);
      }
    });

    return super.init();
  }
};
