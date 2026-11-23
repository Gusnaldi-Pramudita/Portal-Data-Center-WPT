const crypto = require("node:crypto");
const { data, addActivity, save } = require("../models/store");

function list(req, res) {
  res.json(data.cabinets);
}

function validate(body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const room = typeof body.room === "string" ? body.room.trim() : "";
  const totalU = Number(body.totalU);
  const usedU = Number(body.usedU);
  const power = typeof body.power === "string" ? body.power.trim() : "";
  const items = Array.isArray(body.items)
    ? body.items.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : typeof body.items === "string"
      ? body.items.split(",").map((item) => item.trim()).filter(Boolean)
      : [];
  if (!name || !room || !Number.isInteger(totalU) || totalU < 1 || totalU > 100) {
    return { error: "Nama, lokasi ruang, dan kapasitas kabinet yang valid wajib diisi." };
  }
  if (!Number.isInteger(usedU) || usedU < 0 || usedU > totalU) {
    return { error: "Unit terpakai harus berada di antara 0 dan kapasitas total." };
  }
  return {
    value: {
      name,
      room,
      totalU,
      usedU,
      power: power || "—",
      status: usedU === totalU ? "Penuh" : usedU / totalU >= 0.85 ? "Hampir penuh" : "Aktif",
      items
    }
  };
}

function create(req, res) {
  const result = validate(req.body);
  if (result.error) return res.status(400).json({ error: result.error });
  if (data.cabinets.some((cabinet) => cabinet.name.toLowerCase() === result.value.name.toLowerCase())) {
    return res.status(409).json({ error: "Nama kabinet sudah digunakan." });
  }
  const cabinet = { id: `cab-${crypto.randomUUID()}`, ...result.value };
  data.cabinets.push(cabinet);
  addActivity("Kabinet dibuat", `${cabinet.name} · ${cabinet.room}`, req.session.user.name);
  save();
  res.status(201).json(cabinet);
}

function update(req, res) {
  const cabinet = data.cabinets.find((entry) => entry.id === req.params.id);
  if (!cabinet) return res.status(404).json({ error: "Kabinet tidak ditemukan." });
  const result = validate(req.body);
  if (result.error) return res.status(400).json({ error: result.error });
  if (data.cabinets.some((entry) => entry.id !== cabinet.id && entry.name.toLowerCase() === result.value.name.toLowerCase())) {
    return res.status(409).json({ error: "Nama kabinet sudah digunakan." });
  }
  Object.assign(cabinet, result.value);
  addActivity("Kabinet diperbarui", `${cabinet.name} · ${cabinet.usedU}/${cabinet.totalU} U`, req.session.user.name);
  save();
  res.json(cabinet);
}

module.exports = { list, create, update };
