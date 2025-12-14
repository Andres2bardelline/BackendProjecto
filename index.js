import express from "express";
import cors from "cors";
import pkg from "pg";
import dotenv from "dotenv";

dotenv.config();
const { Pool } = pkg;

const app = express();
app.use(cors());
app.use(express.json());

// =====================
// CONEXIÓN POSTGRESQL
// =====================
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// =====================
// CREAR TABLAS
// =====================
async function crearTablas() {

  // PROCESOS
  await pool.query(`
    CREATE TABLE IF NOT EXISTS procesos (
      id SERIAL PRIMARY KEY,
      nombre VARCHAR(255) NOT NULL,
      valor NUMERIC(10,2) NOT NULL
    )
  `);

  // VENTAS
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ventas (
      id SERIAL PRIMARY KEY,
      cliente VARCHAR(255),
      cdi VARCHAR(50),
      total NUMERIC(10,2),
      fecha TIMESTAMP DEFAULT NOW()
    )
  `);

  // ITEMS DE VENTA
  await pool.query(`
    CREATE TABLE IF NOT EXISTS venta_items (
      id SERIAL PRIMARY KEY,
      venta_id INTEGER REFERENCES ventas(id) ON DELETE CASCADE,
      nombre VARCHAR(255),
      precio NUMERIC(10,2),
      cantidad INTEGER,
      total NUMERIC(10,2)
    )
  `);

  // CITAS (SIN NUMERO)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS citas (
      id SERIAL PRIMARY KEY,
      nombres VARCHAR(255),
      cedula VARCHAR(50),
      tratamiento VARCHAR(255),
      fecha DATE,
      hora TIME
    )
  `);
}

// =====================
// LIMPIAR COLUMNA "numero"
// =====================
async function limpiarTablaCitas() {
  try {
    const check = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'citas'
      AND column_name = 'numero'
    `);

    if (check.rows.length > 0) {
      await pool.query(`ALTER TABLE citas DROP COLUMN numero`);
      console.log("🧹 Columna 'numero' eliminada de citas");
    }
  } catch (error) {
    console.error("Error limpiando tabla citas:", error.message);
  }
}

// =====================
// INICIALIZAR DB
// =====================
crearTablas()
  .then(limpiarTablaCitas)
  .catch(console.error);

// =====================
// PROCESOS
// =====================
app.get("/procesos", async (_, res) => {
  const result = await pool.query("SELECT * FROM procesos ORDER BY nombre");
  res.json(result.rows);
});

app.post("/procesos", async (req, res) => {
  const { nombre, valor } = req.body;
  const result = await pool.query(
    "INSERT INTO procesos (nombre, valor) VALUES ($1,$2) RETURNING *",
    [nombre, valor]
  );
  res.json(result.rows[0]);
});

app.put("/procesos/:id", async (req, res) => {
  const { id } = req.params;
  const { nombre, valor } = req.body;
  const result = await pool.query(
    "UPDATE procesos SET nombre=$1, valor=$2 WHERE id=$3 RETURNING *",
    [nombre, valor, id]
  );
  res.json(result.rows[0]);
});

app.delete("/procesos/:id", async (req, res) => {
  await pool.query("DELETE FROM procesos WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

// =====================
// VENTAS
// =====================
app.post("/ventas", async (req, res) => {
  const { cliente, cdi, items, total } = req.body;

  const venta = await pool.query(
    "INSERT INTO ventas (cliente, cdi, total) VALUES ($1,$2,$3) RETURNING *",
    [cliente, cdi, total]
  );

  for (const item of items) {
    await pool.query(
      `INSERT INTO venta_items 
       (venta_id, nombre, precio, cantidad, total)
       VALUES ($1,$2,$3,$4,$5)`,
      [
        venta.rows[0].id,
        item.nombre,
        item.precio,
        item.cantidad,
        item.total
      ]
    );
  }

  res.json({ mensaje: "Venta guardada ✅" });
});

app.get("/ventas", async (_, res) => {
  try {
    const ventasResult = await pool.query(
      "SELECT * FROM ventas ORDER BY fecha DESC"
    );

    const ventas = [];

    for (const venta of ventasResult.rows) {
      const itemsResult = await pool.query(
        "SELECT nombre, precio, cantidad, total FROM venta_items WHERE venta_id=$1",
        [venta.id]
      );

      ventas.push({
        ...venta,
        items: itemsResult.rows
      });
    }

    res.json(ventas);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/ventas/:id", async (req, res) => {
  await pool.query("DELETE FROM ventas WHERE id=$1", [req.params.id]);
  res.json({ mensaje: "Venta eliminada ✅" });
});
// ===========================
// OBTENER UNA SOLA VENTA (DETALLE)
// ===========================
app.get("/ventas/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // 1️⃣ Obtener la venta
    const ventaResult = await pool.query(
      "SELECT * FROM ventas WHERE id=$1",
      [id]
    );

    if (ventaResult.rows.length === 0) {
      return res.status(404).json({ error: "Venta no encontrada" });
    }

    // 2️⃣ Obtener sus items
    const itemsResult = await pool.query(
      "SELECT nombre, precio, cantidad, total FROM venta_items WHERE venta_id=$1",
      [id]
    );

    // 3️⃣ Respuesta final
    res.json({
      ...ventaResult.rows[0],
      items: itemsResult.rows
    });

  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =====================
// CITAS
// =====================
app.post("/citas", async (req, res) => {
  try {
    const { nombres, cedula, tratamiento, fecha, hora } = req.body;

    const result = await pool.query(
      `INSERT INTO citas (nombres, cedula, tratamiento, fecha, hora)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [nombres, cedula, tratamiento, fecha, hora]
    );

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/citas", async (_, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM citas ORDER BY fecha, hora"
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/citas/:id", async (req, res) => {
  await pool.query("DELETE FROM citas WHERE id=$1", [req.params.id]);
  res.json({ mensaje: "Cita eliminada ✅" });
});

// =====================
app.get("/", (_, res) => {
  res.json({ mensaje: "API Attenta funcionando 🚀" });
});

// =====================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`Servidor activo en puerto ${PORT}`)
);
