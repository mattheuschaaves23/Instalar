import documents from '../../../../shared/legalDocuments.json';

export const accountTerms = {
  terms: documents.terms.version,
  privacy: documents.privacy.version,
};

export default function AccountTerms({ registration = false }) {
  const links = (
    <>
      <a className="underline" target="_blank" rel="noopener noreferrer" href="/termos">Termos de Uso</a>
      {registration ? ' e li a ' : ' e '}
      <a className="underline" target="_blank" rel="noopener noreferrer" href="/privacidade">Política de Privacidade</a>.
    </>
  );
  return registration ? (
    <label className="flex items-start gap-3 py-2 text-sm leading-5">
      <input className="mt-0.5 size-5 shrink-0" name="acceptTerms" type="checkbox" required />
      <span>Aceito os {links}</span>
    </label>
  ) : <p className="text-sm leading-5">Antes de continuar, consulte os {links}</p>;
}
