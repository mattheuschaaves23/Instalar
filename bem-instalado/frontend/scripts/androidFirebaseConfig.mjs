import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PACKAGE_ID = 'br.com.instalapro.instaladores';

export function parseAndroidFirebaseConfig(raw, expectedProjectId) {
  if (!String(raw || '').trim()) {
    throw new Error('Configure o segredo ANDROID_GOOGLE_SERVICES_JSON no GitHub.');
  }
  const projectId = String(expectedProjectId || '').trim();
  if (!projectId) {
    throw new Error('Configure a variável FIREBASE_ANDROID_PROJECT_ID no GitHub.');
  }

  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    throw new Error('ANDROID_GOOGLE_SERVICES_JSON não contém JSON válido.');
  }
  if (config?.type === 'service_account' || config?.private_key) {
    throw new Error('O build exige google-services.json do app Android, não a conta de serviço.');
  }
  const projectNumber = config?.project_info?.project_number;
  if (config?.project_info?.project_id !== projectId || !/^\d+$/.test(projectNumber ?? '')) {
    throw new Error('O google-services.json não corresponde ao projeto Firebase configurado.');
  }
  const matchingClients = Array.isArray(config.client)
    ? config.client.filter((client) => client?.client_info?.android_client_info?.package_name === PACKAGE_ID)
    : [];
  const client = matchingClients[0];
  const appId = String(client?.client_info?.mobilesdk_app_id || '');
  if (matchingClients.length !== 1
    || !appId.startsWith(`1:${projectNumber}:android:`)
    || !/^[\da-f]+$/i.test(appId.split(':')[3] || '')
    || appId.split(':').length !== 4
    || !Array.isArray(client.api_key)
    || !client.api_key.some((key) => typeof key?.current_key === 'string' && key.current_key.trim())) {
    throw new Error(`O google-services.json não contém um app Firebase válido para ${PACKAGE_ID}.`);
  }
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = parseAndroidFirebaseConfig(
      process.env.ANDROID_GOOGLE_SERVICES_JSON,
      process.env.FIREBASE_ANDROID_PROJECT_ID,
    );
    writeFileSync(new URL('../android/app/google-services.json', import.meta.url), JSON.stringify(config));
    console.log('Configuração Firebase Android validada para a compilação.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
