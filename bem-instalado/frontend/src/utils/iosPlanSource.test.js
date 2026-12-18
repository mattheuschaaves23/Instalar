// Trava do iPhone (App Store, diretrizes 3.1.1 e 3.1.3): inventario de todo arquivo do app que
// fala de plano, Pro, Gratis ou assinatura, ou que leva a /subscription. Ordem do Fellipe em
// 09/12/2026: no iPhone nada disso aparece; Android e site seguem iguais.
//
// Se este teste falhou depois de um merge (por exemplo, o redesenho):
// 1. Veja a linha nova. Se a tela aparece no app do iPhone, esconda o trecho com hidesPlans()
//    (utils/storePlanCopy.js), como nas outras telas, e cubra a tela no iosPlanVisibility.test.jsx.
// 2. So depois atualize a contagem aqui. Arquivo novo entra com a categoria certa.
//
// Para provar a trava numa copia do codigo: IOS_PLAN_SRC=/caminho/da/copia/src npx vitest run <este arquivo>
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC = globalThis.process?.env?.IOS_PLAN_SRC || path.resolve(__dirname, '..');
const PLAN_TEXT = /\bPro\b|\b[Pp]lanos?\b|\b[Aa]ssin(?:e|ar|atura|aturas)\b|Gr[aá]tis|Gratuito|\b[Uu]pgrade\b|\/subscription|<PlanUsage|<ProFeatureNotice/;
const GATE = /\bhidesPlans\(|\bisIosHiddenPath\(/;

// [categoria, linhas que citam plano]
// iphone: aparece no app do iPhone; cada trecho passa por hidesPlans()/isIosHiddenPath() ou pelos
//         componentes PlanUsage e ProFeatureNotice, que somem no iPhone.
// fora:   nao aparece no app do iPhone (site, ADM, tela de plano bloqueada no iPhone, menu antigo).
// dado:   nome de rota, dado ou classificacao, sem texto na tela.
// legal:  texto legal (privacidade e exclusao de conta), mantido de proposito.
const INVENTORY = {
  'App.jsx': ['iphone', 2],
  'components/Auth/Login.jsx': ['iphone', 1],
  'components/Auth/Register.jsx': ['iphone', 2],
  'components/Budgets/BudgetForm.jsx': ['iphone', 4],
  'components/Budgets/Budgets.jsx': ['iphone', 2],
  'components/Clients/Clients.jsx': ['iphone', 2],
  'components/Dashboard/Dashboard.jsx': ['iphone', 5],
  'components/Layout/InstallerPanelShell.jsx': ['iphone', 2],
  'components/Opportunities/Opportunities.jsx': ['iphone', 5],
  'components/PdfBranding/PdfBranding.jsx': ['iphone', 5],
  'components/Profile/ClientProfileLink.jsx': ['iphone', 3],
  'components/Profile/ProfileEditor.jsx': ['iphone', 4],
  'components/Profile/ProfileSocialMedia.jsx': ['iphone', 1],
  'components/Reviews/ReviewsDashboard.jsx': ['iphone', 3],
  'components/Settings/Settings.jsx': ['iphone', 5],
  'components/Subscription/PlanUsage.jsx': ['iphone', 6],
  'components/Support/SupportCentral.jsx': ['iphone', 6],
  'utils/storePlanCopy.js': ['iphone', 6],
  'components/Admin/AdminDashboard.jsx': ['fora', 4],
  'components/Admin/AdminViews.jsx': ['fora', 8],
  'components/Admin/AdminWorkspace.jsx': ['fora', 1],
  'components/Layout/Header.jsx': ['fora', 3],
  'components/Layout/Sidebar.jsx': ['fora', 2],
  'components/Public/EntryPortal.jsx': ['fora', 1],
  'components/Subscription/Subscription.jsx': ['fora', 35],
  'components/Subscription/SubscriptionOfferPreview.jsx': ['fora', 21],
  'components/Layout/Layout.jsx': ['dado', 1],
  'components/Products/Products.jsx': ['dado', 1],
  'components/Notifications/notificationView.js': ['dado', 1],
  'contexts/SubscriptionContext.jsx': ['dado', 3],
  'utils/routeModules.js': ['dado', 1],
  'utils/panelListCache.js': ['dado', 6],
  'components/Public/AccountDeletionPage.jsx': ['legal', 2],
  'components/Public/LegalPage.jsx': ['legal', 7],
};

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(jsx?|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

const isComment = (line) => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line);

function planLines(file) {
  return fs.readFileSync(file, 'utf8').split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => !isComment(line) && PLAN_TEXT.test(line));
}

const found = Object.fromEntries(sourceFiles(SRC)
  .map((file) => [path.relative(SRC, file).split(path.sep).join('/'), planLines(file)])
  .filter(([, lines]) => lines.length));

describe('inventário de texto de plano (trava do iPhone)', () => {
  it('nenhum arquivo novo ou trecho novo fala de plano sem passar pela revisão do iPhone', () => {
    const problems = [];
    for (const [file, lines] of Object.entries(found)) {
      const expected = INVENTORY[file];
      if (!expected) {
        problems.push(`${file}: arquivo novo cita plano/Pro/assinatura:\n${lines.map((item) => `  ${item.number}: ${item.line.trim()}`).join('\n')}`);
      } else if (expected[1] !== lines.length) {
        problems.push(`${file} (${expected[0]}): ${lines.length} linhas citam plano/Pro/assinatura, o inventário diz ${expected[1]}:\n${lines.map((item) => `  ${item.number}: ${item.line.trim()}`).join('\n')}`);
      }
    }
    for (const file of Object.keys(INVENTORY)) {
      if (!found[file]) problems.push(`${file}: saiu do código ou deixou de citar plano; tire do inventário.`);
    }
    expect(problems, problems.join('\n\n')).toEqual([]);
  });

  // PlanUsage e ProFeatureNotice somem sozinhos no iPhone; o resto precisa de hidesPlans().
  const withoutSelfHidingComponents = (text) => text
    .replace(/<ProFeatureNotice[\s\S]*?<\/ProFeatureNotice>/g, '')
    .replace(/<PlanUsage\b[^>]*\/>/g, '');

  it('toda tela do iPhone que cita plano passa pela trava', () => {
    const ungated = Object.entries(INVENTORY)
      .filter(([file, [category]]) => category === 'iphone' && found[file])
      .filter(([file]) => {
        const text = fs.readFileSync(path.join(SRC, file), 'utf8');
        if (GATE.test(text)) return false;
        return withoutSelfHidingComponents(text).split('\n').some((line) => !isComment(line) && PLAN_TEXT.test(line));
      })
      .map(([file]) => file);
    expect(ungated).toEqual([]);
  });
});
