const pool = require('../config/database');

module.exports = async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `
        SELECT id, is_admin, admin_mfa_enabled
        FROM users
        WHERE id = $1 AND deleted_at IS NULL
      `,
      [req.userId]
    );

    const user = rows[0];

    if (!user) {
      return res.status(401).json({ error: 'Usuário não autenticado.' });
    }

    if (!user.is_admin) {
      return res.status(403).json({ error: 'Acesso restrito ao administrador do sistema.' });
    }

    if ((user.admin_mfa_enabled || process.env.ADMIN_MFA_REQUIRED === 'true') && !req.adminMfa?.verified) {
      return res.status(403).json({ error: 'Confirme o segundo fator para acessar o painel.', code: 'ADMIN_MFA_REQUIRED' });
    }

    return next();
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao validar permissão de administrador.' });
  }
};
