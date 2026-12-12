// App do iPhone (App Store): o que o aparelho e a revisão da Apple exigem do projeto nativo.
// - Campo de foto do WebView oferece "Tirar foto": sem NSCameraUsageDescription o iOS fecha o
//   app na hora (e o vídeo do upload de propaganda pede também o microfone).
// - Nome embaixo do ícone igual ao nome da loja (InstalarPro, escolhido pelo Leo em 19/11):
//   diretriz 2.3.8 da Apple.
// - Login com Google fica fora do iPhone: a diretriz 4.8 exigiria um login equivalente
//   (Sign in with Apple) e o retorno do Google ao app não existe no iOS.
// - Envio à App Store só por disparo manual, com segredos fora do código.
import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { parse } from 'yaml';
import { AD_FILE_ACCEPT } from './dashboardAdMedia';

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8');
const infoPlist = read('../../ios/App/App/Info.plist');
const project = read('../../ios/App/App.xcodeproj/project.pbxproj');

// Valor de uma chave do Info.plist: string, true ou false.
function plistValue(key) {
  const match = infoPlist.match(new RegExp(`<key>${key}</key>\\s*(?:<string>([^<]*)</string>|<(true|false)\\s*/>)`));
  if (!match) return undefined;
  return match[1] !== undefined ? match[1].trim() : match[2] === 'true';
}

const settings = (name) => [...project.matchAll(new RegExp(`${name} = ([^;]+);`, 'g'))].map((m) => m[1].replace(/"/g, ''));

describe('Info.plist do app iOS', () => {
  it('explica em português o uso da câmera, que o campo de foto do app abre', () => {
    const text = plistValue('NSCameraUsageDescription');
    expect(text, 'sem NSCameraUsageDescription o iOS fecha o app ao escolher "Tirar foto"').toBeTruthy();
    expect(text).toMatch(/InstalarPro/);
    expect(text).toMatch(/câmera/);
    expect(text).toMatch(/foto/);
  });

  it('explica o microfone enquanto algum upload aceitar vídeo (gravar vídeo usa áudio)', () => {
    const acceptsVideo = Object.values(AD_FILE_ACCEPT).some((accept) => /video\//.test(accept));
    if (!acceptsVideo) return;
    const text = plistValue('NSMicrophoneUsageDescription');
    expect(text, 'sem NSMicrophoneUsageDescription o iOS fecha o app ao gravar vídeo').toBeTruthy();
    expect(text).toMatch(/InstalarPro/);
    expect(text).toMatch(/microfone/);
  });

  it('mostra no aparelho o mesmo nome da loja e fala português', () => {
    expect(plistValue('CFBundleDisplayName')).toBe('InstalarPro');
    expect(plistValue('CFBundleDevelopmentRegion')).toBe('pt-BR');
  });

  it('declara que só usa criptografia isenta (HTTPS), para não travar cada build na conformidade de exportação', () => {
    expect(plistValue('ITSAppUsesNonExemptEncryption')).toBe(false);
  });
});

describe('projeto Xcode', () => {
  it('versão 1.0.38, a mesma do Android enviado à análise', () => {
    expect(settings('MARKETING_VERSION')).toEqual(['1.0.38', '1.0.38']);
    expect(settings('CURRENT_PROJECT_VERSION')).toEqual(['38', '38']);
  });

  it('primeira versão só para iPhone (dá para incluir iPad depois; tirar depois de publicado não dá)', () => {
    expect(settings('TARGETED_DEVICE_FAMILY')).toEqual(['1', '1']);
  });

  it('idioma de desenvolvimento em português, igual ao Info.plist', () => {
    expect(project).toMatch(/developmentRegion = "pt-BR";/);
    expect(project).toMatch(/knownRegions = \([^)]*"pt-BR"[^)]*\);/);
  });

  it('identificador igual ao do Android e do capacitor.config.json', () => {
    const config = JSON.parse(read('../../capacitor.config.json'));
    expect(settings('PRODUCT_BUNDLE_IDENTIFIER')).toEqual([config.appId, config.appId]);
    expect(config.appId).toBe('br.com.instalapro.instaladores');
  });
});

describe('workflow de envio ao TestFlight', () => {
  const workflowUrl = new URL('../../../../.github/workflows/ios-testflight.yml', import.meta.url);
  const workflow = existsSync(workflowUrl) ? readFileSync(workflowUrl, 'utf8') : '';

  it('só roda por disparo manual (nunca em push ou pull request de fork)', () => {
    expect(workflow, '.github/workflows/ios-testflight.yml não existe').not.toBe('');
    const on = workflow.split(/\njobs:/)[0];
    expect(on).toMatch(/workflow_dispatch:/);
    expect(on).not.toMatch(/\n\s+push:/);
    expect(on).not.toMatch(/pull_request/);
  });

  it('gera o app web no modo ios e sincroniza o projeto antes de assinar', () => {
    expect(workflow).toContain('npm run build:ios:web');
    expect(workflow).toContain('npx cap sync ios');
  });

  it('distingue novas tentativas no número do build', () => {
    const { jobs: { testflight } } = parse(workflow);
    const version = testflight.steps.find(({ name }) => name === 'Número do build');
    expect(version.run).toContain('${GITHUB_RUN_NUMBER}.${GITHUB_RUN_ATTEMPT}');
    expect(version.run).toContain('grep -F');
  });

  it('só assina ou envia com opt-in; sem opt-in, compila para o simulador', () => {
    const config = parse(workflow);
    expect(config.on.workflow_dispatch.inputs.enviar_ao_testflight.default).toBe(false);
    const { steps } = config.jobs.testflight;
    const signing = steps.filter(({ name }) => /Conferir segredos|Preparar assinatura|\.ipa assinado|Enviar ao App Store/.test(name));
    expect(signing).toHaveLength(4);
    expect(signing.every((step) => step.if === '${{ inputs.enviar_ao_testflight }}')).toBe(true);
    const unsigned = steps.find(({ name }) => name === 'Compilar sem assinatura no simulador');
    expect(unsigned.if).toBe('${{ !inputs.enviar_ao_testflight }}');
    expect(unsigned.run).toContain('CODE_SIGNING_ALLOWED=NO');
    expect(steps.some(({ uses }) => (uses || '').startsWith('actions/upload-artifact'))).toBe(false);
  });

  it('chaves da Apple só por segredo do repositório, nunca escritas no arquivo', () => {
    for (const name of ['APP_STORE_CONNECT_ISSUER_ID', 'APP_STORE_CONNECT_KEY_IDENTIFIER', 'APP_STORE_CONNECT_PRIVATE_KEY', 'CERTIFICATE_PRIVATE_KEY']) {
      expect(workflow).toContain(`\${{ secrets.${name} }}`);
    }
    expect(workflow).not.toMatch(/BEGIN (RSA |EC )?PRIVATE KEY/);
  });

  it('não entrega as credenciais de assinatura aos passos de dependências, build web ou artefato', () => {
    const { env, jobs: { testflight: job } } = parse(workflow);
    const isAppleSecret = (entry) => /secrets\.(?:APP_STORE_CONNECT_|CERTIFICATE_PRIVATE_KEY)/.test(entry);
    const credentials = (stepEnv) => Object.values(stepEnv || {}).filter(isAppleSecret);
    expect(credentials(env)).toHaveLength(0);
    expect(credentials(job.env)).toHaveLength(0);
    expect(job.steps.filter(({ env: stepEnv }) => credentials(stepEnv).length).map(({ name }) => name)).toEqual([
      'Conferir segredos da Apple',
      'Preparar assinatura (certificado e perfil da App Store)',
      'Enviar ao App Store Connect (TestFlight)',
    ]);
    const publish = job.steps.find(({ name }) => name === 'Enviar ao App Store Connect (TestFlight)');
    expect(publish.env).not.toHaveProperty('CERTIFICATE_PRIVATE_KEY');
  });
});

it('valida o simulador antes de mesclar alterações do app sem usar segredos nem assinar', () => {
  const config = parse(readFileSync(new URL('../../../../.github/workflows/ios.yml', import.meta.url), 'utf8'));
  expect(config.on.pull_request.branches).toEqual(['main']);
  expect(config.on.pull_request.paths).toContain('bem-instalado/frontend/ios/**');
  const steps = config.jobs['validate-ios'].steps;
  expect(steps[0].with['persist-credentials']).toBe(false);
  expect(steps.find(({ run }) => run?.includes('xcodebuild \\')).run).toContain('CODE_SIGNING_ALLOWED=NO');
  expect(JSON.stringify(config)).not.toMatch(/secrets\.|upload-artifact|app-store-connect publish/);
});

const fixtures = vi.hoisted(() => ({ platform: 'ios' }));
vi.mock('./nativePlatform', () => ({
  isNativeStoreApp: () => fixtures.platform !== 'web',
  isIosInstallerApp: () => fixtures.platform === 'ios',
  getNativeStorePlatform: () => fixtures.platform,
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ loading: false, login: vi.fn(), logout: vi.fn(), register: vi.fn(), user: null }),
}));
vi.mock('../hooks/useAuthCapabilities', () => ({ default: () => ({ password_reset: true, oauth: { google: true } }) }));
vi.mock('../services/api', () => ({ default: { get: vi.fn(async () => ({ data: {} })), post: vi.fn() } }));

const { default: Login } = await import('../components/Auth/Login');
const loginText = () => renderToStaticMarkup(<MemoryRouter><Login /></MemoryRouter>);

describe('login do instalador no iPhone', () => {
  it('não mostra "Continuar com Google" no iOS, mesmo com o Google ligado no backend', () => {
    fixtures.platform = 'ios';
    expect(loginText()).not.toMatch(/Google/);
  });

  it('o Android continua com o Google', () => {
    fixtures.platform = 'android';
    expect(loginText()).toMatch(/Continuar com Google/);
  });
});
