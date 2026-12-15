import { EstadoErro } from '../Layout/Estado';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import api from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import InstallerProfile from '../Public/InstallerProfile';
import DecoratingWallLoader from '../Layout/DecoratingWallLoader';
import ProfileEditor from './ProfileEditor';
import ProfileReadiness from './ProfileReadiness';
import ClientProfileLink from './ClientProfileLink';
import { getProfileEditSection } from './profileEditing';
import { buildOwnerProfilePreview } from './profilePresentation';
import { PanelListNotice } from '../../utils/usePanelList';
import { isPanelAccessError } from '../../utils/panelListCache';
import './Profile.css';
import '../../styles/telas.css';
import './MeuPerfil.css';

export default function Profile() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [fetchedProfile, setProfile] = useState(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [publicPreview, setPublicPreview] = useState(null);
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [editorMounted, setEditorMounted] = useState(false);
  const editing = params.get('editar') === '1';
  const profile = accessDenied ? null
    : fetchedProfile?.id != null && String(fetchedProfile.id) === String(user?.id) ? fetchedProfile
    : !editing && user?.id ? user : null;
  useEffect(() => { if (editing) setEditorMounted(true); }, [editing]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setAccessDenied(false);
    setPublicPreview(null);
    setPreviewUnavailable(false);
    api.get('/users/profile', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setProfile(data); })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setAccessDenied(isPanelAccessError(cause));
        setError(cause.response?.data?.error || 'Não foi possível carregar seu perfil. Seus dados não foram alterados.');
      });
    return () => controller.abort();
  }, [user?.id, attempt]);

  const [previewAttempt, setPreviewAttempt] = useState(0);
  const retryPreview = () => setPreviewAttempt((value) => value + 1);
  useEffect(() => {
    if (!profile?.id || editing) return undefined;
    const controller = new AbortController();
    setPreviewUnavailable(false);
    // The public endpoint already offers an authenticated owner preview, even before publication.
    api.get(`/public/installers/${profile.id}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (Number(data?.installer?.id) === Number(profile.id)) setPublicPreview(data);
        else setPreviewUnavailable(true);
      })
      .catch(() => { if (!controller.signal.aborted) setPreviewUnavailable(true); });
    return () => controller.abort();
  }, [profile?.id, editing, previewAttempt]);

  const fallbackPreview = useMemo(() => buildOwnerProfilePreview(profile || {}), [profile]);
  const preview = Number(publicPreview?.installer?.id) === Number(profile?.id) ? publicPreview : fallbackPreview;
  const openRequiredData = useCallback(() => navigate('/profile?editar=1&secao=dados'), [navigate]);
  const restoreEditor = useCallback(() => navigate('/profile?editar=1'), [navigate]);
  const closeEditor = useCallback(() => setEditorMounted(false), []);
  const showProfile = useCallback(() => { closeEditor(); navigate('/profile', { replace: true }); }, [closeEditor, navigate]);
  const retryProfile = () => setAttempt((value) => value + 1);
  if (error && !profile) return <section className="tl-pagina pf-pagina profile-owner-page profile-load-error"><header className="tl-cabecalho"><div><h1 className="tl-titulo">Meu perfil</h1></div></header><EstadoErro onTentar={retryProfile} titulo="Seu perfil não carregou">{error}</EstadoErro></section>;
  if (!profile) return <DecoratingWallLoader embedded phrase="Abrindo seu perfil profissional." />;
  return <>
    {editing || editorMounted ? <ProfileEditor active={editing} initialProfile={profile} initialSection={getProfileEditSection(params.get('secao'))} onBack={closeEditor} onResume={restoreEditor} onCancel={showProfile} onSaved={(savedProfile) => { setProfile(savedProfile); setPublicPreview(null); showProfile(); }} /> : null}
    {!editing ? (
    <section className="tl-pagina pf-pagina profile-owner-page">
      <header className="tl-cabecalho profile-owner-heading">
        <div><h1 className="tl-titulo">Meu perfil</h1><p className="tl-sub">É assim que o cliente vê você.</p></div>
      </header>
      <PanelListNotice error={error} onRetry={retryProfile} />
      <ClientProfileLink key={profile.id} />
      <ProfileReadiness profile={profile} onEdit={openRequiredData} />
      {previewUnavailable ? <p className="tl-apoio">Não foi possível atualizar avaliações ou agenda. <button className="tl-link" onClick={retryPreview} type="button">Atualizar prévia</button></p> : null}
      <InstallerProfile ownerPreview={preview} />
    </section>
    ) : null}
  </>;
}
