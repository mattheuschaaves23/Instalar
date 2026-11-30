import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseAndroidFirebaseConfig } from './androidFirebaseConfig.mjs';

const projectId = 'instalapro-qa-example';
const fixture = {
  project_info: { project_id: projectId, project_number: '123456789' },
  client: [{
    client_info: {
      mobilesdk_app_id: '1:123456789:android:deadbeef',
      android_client_info: { package_name: 'br.com.instalapro.instaladores' },
    },
    api_key: [{ current_key: 'fixture-key-only' }],
  }],
};

describe('configuração Firebase do Android', () => {
  it('aceita o app Android do mesmo projeto', () => {
    expect(parseAndroidFirebaseConfig(JSON.stringify(fixture), projectId)).toEqual(fixture);
  });

  it('recusa config ausente, de outro projeto, ou a chave da conta de serviço sem expô-la', () => {
    expect(() => parseAndroidFirebaseConfig('', projectId)).toThrow(/ANDROID_GOOGLE_SERVICES_JSON/);
    expect(() => parseAndroidFirebaseConfig('{}')).toThrow(/FIREBASE_ANDROID_PROJECT_ID/);
    expect(() => parseAndroidFirebaseConfig('{fixture-secreta}', projectId)).toThrow('ANDROID_GOOGLE_SERVICES_JSON não contém JSON válido.');
    expect(() => parseAndroidFirebaseConfig(JSON.stringify(fixture), 'other-project')).toThrow(/não corresponde/);
    expect(() => parseAndroidFirebaseConfig('{"type":"service_account","private_key":"segredo"}', projectId)).toThrow('O build exige google-services.json do app Android, não a conta de serviço.');
  });

  it('recusa pacote incorreto, duplicado ou remetente incompatível', () => {
    const wrongPackage = structuredClone(fixture);
    wrongPackage.client[0].client_info.android_client_info.package_name = 'br.com.outro';
    const wrongSender = structuredClone(fixture);
    wrongSender.client[0].client_info.mobilesdk_app_id = '1:999999:android:deadbeef';
    for (const config of [wrongPackage, wrongSender, { ...fixture, client: [...fixture.client, ...fixture.client] }]) {
      expect(() => parseAndroidFirebaseConfig(JSON.stringify(config), projectId)).toThrow(/app Firebase válido/);
    }
  });

  it('valida a configuração antes do build e os recursos no APK antes do upload', () => {
    const workflow = parse(readFileSync(new URL('../../../.github/workflows/android.yml', import.meta.url), 'utf8'));
    const steps = workflow.jobs['build-android'].steps;
    const configIndex = steps.findIndex(({ run }) => run?.includes('androidFirebaseConfig.mjs'));
    const buildIndex = steps.findIndex(({ run }) => run?.includes('bundleRelease'));
    const checkIndex = steps.findIndex(({ run }) => run?.includes('google_app_id') && run?.includes('gcm_defaultSenderId'));
    const uploadIndex = steps.findIndex(({ uses }) => uses?.includes('actions/upload-artifact'));
    expect(configIndex).toBeGreaterThanOrEqual(0);
    expect(steps[configIndex].env.ANDROID_GOOGLE_SERVICES_JSON).toBe('${{ secrets.ANDROID_GOOGLE_SERVICES_JSON }}');
    expect(buildIndex).toBeGreaterThan(configIndex);
    expect(checkIndex).toBeGreaterThan(buildIndex);
    expect(uploadIndex).toBeGreaterThan(checkIndex);
  });
});
