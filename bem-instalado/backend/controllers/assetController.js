const pool = require('../config/database');
const { decodeAssetKey, publicAssetUrl, streamStoredAsset } = require('../services/objectStorage');
const { blockPairAllowedSql } = require('../services/moderationAccess');
const { publicOrigin } = require('../../shared/legalDocuments.json');

const publicKinds = new Set(['logo', 'installer-photo', 'gallery', 'request-photo']);

function getKind(pathname) {
  return String(pathname || '').split('/')[2] || '';
}

exports.getPublicAsset = async (req, res) => {
  const pathname = decodeAssetKey(req.params.assetKey);
  const kind = getKind(pathname);
  res.set('Cache-Control', 'private, no-store');
  if (!pathname || !publicKinds.has(kind)) {
    return res.status(404).json({ error: 'Arquivo não encontrado.' });
  }

  try {
    const viewerId = req.userId ?? null;
    if (kind === 'request-photo') {
      const assetUrl = publicAssetUrl(pathname);
      const { rows: [visibility] } = await pool.query(`
        SELECT COUNT(*)::integer AS uses, COALESCE(BOOL_OR(
          sr.client_user_id = $3::integer OR sr.selected_installer_id = $3::integer OR (
            sr.moderation_hidden_at IS NULL AND ${blockPairAllowedSql('sr.client_user_id', '$3')}
          )
        ), FALSE) AS visible
        FROM service_requests sr
        WHERE sr.photo_urls ? $1 OR sr.photo_urls ? $2
      `, [assetUrl, new URL(assetUrl, publicOrigin).href, viewerId]);
      if (visibility?.uses && !visibility.visible) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    } else {
      const owner = Number(pathname.split('/')[1]);
      if (!Number.isSafeInteger(owner) || owner <= 0 || owner > 2147483647) {
        return res.status(404).json({ error: 'Arquivo não encontrado.' });
      }
      const { rowCount } = await pool.query(`
        SELECT 1 FROM users u WHERE u.id = $1 AND u.deleted_at IS NULL
          AND (u.id = $2::integer OR (
            u.moderation_hidden_at IS NULL AND ${blockPairAllowedSql('u.id', '$2')}
          ))
      `, [owner, viewerId]);
      if (!rowCount) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    }
    const found = await streamStoredAsset(pathname, res, { cacheControl: 'private, no-store' });
    if (!found) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    return undefined;
  } catch (_error) {
    return res.status(503).json({ error: 'Arquivo temporariamente indisponível.' });
  }
};
