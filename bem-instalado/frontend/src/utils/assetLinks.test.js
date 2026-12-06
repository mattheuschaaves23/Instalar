import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// O app da Play Store e reassinado pela Google (Play App Signing). Sem a SHA-256 dessa
// chave no assetlinks.json, o Android nao associa o dominio ao app e o retorno do login
// com Google abre no navegador em vez de voltar ao app (aviso do Play Console desde 28/11:
// "2 deep links may be failing"). A chave de upload (4B:4F) continua para o APK do site.
const CHAVE_UPLOAD = '4B:4F:56:22:FB:36:75:D1:8E:62:22:71:72:D1:9C:12:FD:4E:E1:19:E7:06:0E:8F:FB:6E:1B:23:27:DE:C0:D3';
const CHAVE_PLAY_APP_SIGNING = 'B9:3C:A0:4A:C4:DC:47:26:75:F0:F8:12:D0:46:0C:03:C1:47:FD:1A:11:D4:AC:EB:06:9C:A3:F3:6B:EA:9C:1D';

const lerJson = caminho => JSON.parse(readFileSync(new URL(caminho, import.meta.url), 'utf8'));

describe('assetlinks.json (dominio associado ao app Android)', () => {
  const links = lerJson('../../public/.well-known/assetlinks.json');
  const appId = lerJson('../../capacitor.config.json').appId;
  const doApp = links.filter(item => item.target?.namespace === 'android_app' && item.target?.package_name === appId);

  it('declara o pacote do app com handle_all_urls', () => {
    expect(doApp.length).toBeGreaterThan(0);
    for (const item of doApp) expect(item.relation).toContain('delegate_permission/common.handle_all_urls');
  });

  it('aceita o app instalado pela Play Store (chave do Play App Signing)', () => {
    const digitais = doApp.flatMap(item => item.target.sha256_cert_fingerprints);
    expect(digitais).toContain(CHAVE_PLAY_APP_SIGNING);
  });

  it('continua aceitando o APK assinado com a chave de upload', () => {
    const digitais = doApp.flatMap(item => item.target.sha256_cert_fingerprints);
    expect(digitais).toContain(CHAVE_UPLOAD);
  });

  it('usa SHA-256 em maiusculas separada por dois pontos, sem repetir', () => {
    const digitais = doApp.flatMap(item => item.target.sha256_cert_fingerprints);
    for (const digital of digitais) expect(digital).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(new Set(digitais).size).toBe(digitais.length);
  });
});
