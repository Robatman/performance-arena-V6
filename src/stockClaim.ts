// Reclamo atómico de stock. El PATCH solo aplica si el stock sigue siendo el que leímos,
// así que si dos agentes compran la última pieza a la vez solo uno gana y el otro recibe
// "agotado" sin que se le descuente nada.
export type Fetcher = (path: string, options?: any) => Promise<any>;

export async function claimStock(sbFetch: Fetcher, prizeId: string): Promise<{ ok: boolean; left?: number; soldOut?: boolean; error?: boolean }> {
  for (let i = 0; i < 12; i++) {
    const cur = await sbFetch(`reward_catalog?id=eq.${prizeId}&select=stock`);
    const stock = cur?.[0]?.stock;
    if (stock === undefined || stock === null) return { ok: false, error: true };
    if (stock === -1) return { ok: true, left: -1 };
    if (stock <= 0) return { ok: false, soldOut: true };
    const upd = await sbFetch(`reward_catalog?id=eq.${prizeId}&stock=eq.${stock}`, { method: "PATCH", body: JSON.stringify({ stock: stock - 1 }) });
    if (Array.isArray(upd) && upd.length === 1) return { ok: true, left: stock - 1 };
  }
  return { ok: false, soldOut: true };
}

export async function releaseStock(sbFetch: Fetcher, prizeId: string): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const cur = await sbFetch(`reward_catalog?id=eq.${prizeId}&select=stock`).catch(() => null);
    const stock = cur?.[0]?.stock;
    if (stock === undefined || stock === null || stock === -1) return;
    const upd = await sbFetch(`reward_catalog?id=eq.${prizeId}&stock=eq.${stock}`, { method: "PATCH", body: JSON.stringify({ stock: stock + 1 }) }).catch(() => null);
    if (Array.isArray(upd) && upd.length === 1) return;
  }
}

// Edición manual de stock sin pisar cambios ajenos. En vez de escribir el número que la pantalla
// tenía abierto (que puede estar viejo), aplica la DIFERENCIA que el admin hizo (antes → después)
// sobre el stock real de la base. Si no cambió el campo, no escribe nada.
// -1 = ilimitado: ahí sí se escribe el valor absoluto.
export async function applyStockEdit(sbFetch: Fetcher, prizeId: string, before: number, after: number): Promise<number | null> {
  if (!Number.isFinite(after) || before === after) return null;
  const setAbs = async (v: number) => { await sbFetch(`reward_catalog?id=eq.${prizeId}`, { method: "PATCH", body: JSON.stringify({ stock: v }) }); return v; };
  if (after === -1 || before === -1) return setAbs(after);
  for (let i = 0; i < 12; i++) {
    const cur = await sbFetch(`reward_catalog?id=eq.${prizeId}&select=stock`);
    const stock = cur?.[0]?.stock;
    if (stock === undefined || stock === null) throw new Error("no se pudo leer el stock");
    if (stock === -1) return setAbs(after);
    const target = Math.max(0, stock + (after - before));
    if (target === stock) return stock;
    const upd = await sbFetch(`reward_catalog?id=eq.${prizeId}&stock=eq.${stock}`, { method: "PATCH", body: JSON.stringify({ stock: target }) });
    if (Array.isArray(upd) && upd.length === 1) return target;
  }
  throw new Error("el stock cambió mientras se guardaba; intenta de nuevo");
}
