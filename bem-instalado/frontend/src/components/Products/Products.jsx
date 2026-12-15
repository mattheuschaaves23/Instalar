import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import api from '../../services/api';
import { useConfirm } from '../../contexts/ConfirmContext';
import { formatCurrency } from '../../utils/formatters';
import PaginationControls from '../Layout/PaginationControls';
import ProductThumbnail from './ProductThumbnail';
import { matchesProductName, prepareProductPhoto, sortProducts, useProductPhotos } from './productPhotos';
import limits from '../../../../shared/quoteProducts.json';
import Icone from '../Layout/Icone';
import { EstadoCarregando, EstadoErro, EstadoVazio } from '../Layout/Estado';
import '../../styles/telas.css';
import './Products.css';

const emptyProduct = { id: null, name: '', price: '' };

export default function Products() {
  const confirm = useConfirm();
  const [items, setItems] = useState(null);
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);
  const [newPhoto, setNewPhoto] = useState(undefined);
  const [photoError, setPhotoError] = useState('');
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [busca, setBusca] = useState('');
  const lock = useRef(false);
  const photoRequest = useRef(0);
  const nameInput = useRef(null);
  const createTrigger = useRef(null);
  const pageSize = limits.catalogPageSize;
  const ordered = useMemo(() => sortProducts(items ?? []), [items]);
  const filtered = useMemo(() => busca.trim()
    ? ordered.filter((item) => matchesProductName(item.name, busca))
    : ordered, [ordered, busca]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const photos = useProductPhotos(visible);
  const editorPhotos = useProductPhotos(editor?.id && !visible.some((item) => item.id === editor.id) ? [editor] : []);
  const previewPhoto = newPhoto === undefined ? photos[editor?.id] ?? editorPhotos[editor?.id] : newPhoto;

  useEffect(() => {
    const request = new AbortController();
    api.get(limits.catalogPath, { signal: request.signal }).then(({ data }) => {
      if (!request.signal.aborted) setItems(Array.isArray(data) ? data : []);
    }).catch((error) => {
      if (!request.signal.aborted) setFailure(error.response?.data?.error || 'Não foi possível carregar os produtos.');
    });
    return () => request.abort();
  }, [retry]);

  function open(item = emptyProduct) {
    setFailure('');
    resetPhoto();
    setEditor(item);
    requestAnimationFrame(() => nameInput.current?.focus());
  }

  function close() {
    resetPhoto();
    setEditor(null);
    requestAnimationFrame(() => createTrigger.current?.focus());
  }

  function resetPhoto() {
    photoRequest.current += 1;
    setNewPhoto(undefined);
    setPhotoError('');
    setPreparingPhoto(false);
  }

  async function choosePhoto(file) {
    if (!file) return;
    const request = ++photoRequest.current;
    setPhotoError('');
    setPreparingPhoto(true);
    try {
      const photo = await prepareProductPhoto(file);
      if (photoRequest.current === request) setNewPhoto(photo);
    } catch (error) {
      if (photoRequest.current === request) setPhotoError(error.message || 'Não foi possível abrir a foto.');
    } finally {
      if (photoRequest.current === request) setPreparingPhoto(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!editor || lock.current || preparingPhoto) return;
    const name = editor.name.trim();
    if (!name) { setFailure('Informe o nome do produto.'); return; }
    lock.current = true;
    setSaving(true);
    setFailure('');
    try {
      const input = { name, price: Number(editor.price), ...(newPhoto !== undefined ? { photo: newPhoto } : {}) };
      const { data } = editor.id
        ? await api.put(`${limits.catalogPath}/${editor.id}`, input)
        : await api.post(limits.catalogPath, input);
      setItems((current) => [...(current ?? []).filter((item) => item.id !== data.id), data]);
      close();
    } catch (error) {
      setFailure(error.response?.data?.error || 'Não foi possível salvar.');
    } finally { lock.current = false; setSaving(false); }
  }

  async function archive(item) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setFailure('');
    try {
      const approved = await confirm({
        title: 'Arquivar produto?', message: `“${item.name}” sai do catálogo. Os orçamentos já feitos não mudam.`,
        confirmText: 'Arquivar produto',
      });
      if (!approved) return;
      await api.delete(`${limits.catalogPath}/${item.id}`);
      setItems((current) => current.filter((product) => product.id !== item.id));
      if (editor?.id === item.id) close();
    } catch (error) {
      setFailure(error.response?.data?.error || 'Não foi possível arquivar.');
    } finally { lock.current = false; setSaving(false); }
  }

  function updateSearch(value) {
    setBusca(value);
    setPage(1);
  }

  const temFoto = Boolean(newPhoto || (newPhoto === undefined && editor?.photo_version));

  if (editor) {
    return (
      <section className="tl-pagina pd-pagina product-board">
        <button className="tl-botao tl-botao--quieto tl-voltar" disabled={saving} onClick={close} type="button">
          <Icone nome="seta" /> Produtos
        </button>
        <form className="tl-cartao pd-editor" onSubmit={save}>
          <h1 className="tl-titulo">{editor.id ? 'Editar produto' : 'Novo produto'}</h1>
          <div className="pd-foto">
            <ProductThumbnail photo={previewPhoto} preview />
            <div className="pd-foto-acoes">
              <label className="tl-botao pd-foto-botao">
                <Icone nome="foto" /> {temFoto ? 'Trocar foto' : 'Adicionar foto'}
                <input
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" aria-describedby="product-photo-help"
                  aria-invalid={photoError ? true : undefined} aria-label="Foto do produto (opcional)" className="tl-so-leitor" disabled={saving} type="file"
                  onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.target.value = ''; }}
                />
              </label>
              {temFoto && <button className="tl-link" disabled={saving} type="button" onClick={() => { resetPhoto(); setNewPhoto(null); }}>Remover foto</button>}
              <p className="tl-apoio" id="product-photo-help">Opcional. JPG, PNG ou WebP, até 12 MB.</p>
              {preparingPhoto && <p className="tl-apoio" role="status">Preparando a miniatura…</p>}
              {photoError && <p className="pd-erro" role="alert">{photoError}</p>}
            </div>
          </div>
          <div className="tl-campo">
            <label htmlFor="pd-nome">Nome do produto</label>
            <input id="pd-nome" maxLength={limits.maximumNameLength} placeholder="Ex.: Papel vinílico liso, rolo de 10 m" ref={nameInput} required value={editor.name} onChange={(event) => setEditor({ ...editor, name: event.target.value })} />
          </div>
          <div className="tl-campo pd-preco">
            <label htmlFor="pd-preco">Preço padrão (R$)</label>
            <input id="pd-preco" type="number" min="0.01" max={limits.maximumPrice} step="0.01" inputMode="decimal" placeholder="0,00" required value={editor.price} onChange={(event) => setEditor({ ...editor, price: event.target.value })} />
            <p className="tl-apoio">Você pode mudar o preço dentro de cada orçamento.</p>
          </div>
          {failure && <p className="pd-erro" role="alert">{failure}</p>}
          <div className="pd-acoes">
            <button className="tl-botao" disabled={saving} type="button" onClick={close}>Cancelar</button>
            <button className="tl-botao tl-botao--primario" disabled={saving || preparingPhoto} type="submit">{saving ? 'Salvando…' : 'Salvar produto'}</button>
          </div>
        </form>
        {editor.id ? <button className="tl-link pd-arquivar" disabled={saving} type="button" onClick={() => archive(editor)}>Arquivar produto</button> : null}
      </section>
    );
  }

  return (
    <section className="tl-pagina pd-pagina product-board">
      <header className="tl-cabecalho">
        <div><h1 className="tl-titulo">Produtos</h1><p className="tl-sub">Itens e preços que entram nos seus orçamentos.</p></div>
        <div className="tl-acoes">
          <button className="tl-botao tl-botao--primario tl-botao--bloco" disabled={saving || !items} onClick={() => open()} ref={createTrigger} type="button">
            <Icone nome="mais" /> Novo produto
          </button>
        </div>
      </header>
      {items && (items.length > 5 || busca) ? (
        <label className="tl-busca">
          <Icone nome="busca" />
          <input aria-label="Buscar produto" onChange={(event) => updateSearch(event.target.value)} placeholder="Buscar produto" type="search" value={busca} />
        </label>
      ) : null}
      {items === null ? (failure
        ? <EstadoErro onTentar={() => { setFailure(''); setRetry((n) => n + 1); }}>{failure}</EstadoErro>
        : <EstadoCarregando>Carregando produtos…</EstadoCarregando>
      ) : !items.length ? (
        <EstadoVazio icone="pedido" titulo="Nenhum produto ainda">Salve os itens que você mais usa. Eles entram no orçamento com o preço já preenchido.</EstadoVazio>
      ) : !visible.length ? (
        <EstadoVazio acao={<button className="tl-botao" onClick={() => updateSearch('')} type="button">Limpar busca</button>} icone="busca" titulo="Nenhum produto encontrado">Nenhum item do catálogo combina com a busca.</EstadoVazio>
      ) : (
        <>
          {failure ? <p className="pd-erro" role="alert">{failure}</p> : null}
          <ul aria-label="Catálogo de produtos" className="tl-cartao pd-lista">
            {visible.map((item) => (
              <li key={item.id}>
                <button aria-label={`Editar ${item.name}`} className="pd-item" disabled={saving} onClick={() => open(item)} type="button">
                  <ProductThumbnail photo={photos[item.id]} />
                  <span className="pd-item-nome">{item.name}</span>
                  <strong className="pd-item-preco">{formatCurrency(item.price)}</strong>
                  <Icone className="pd-item-seta" nome="seta" />
                </button>
              </li>
            ))}
          </ul>
          <PaginationControls currentPage={currentPage} onPageChange={setPage} totalPages={totalPages} />
          <footer className="tl-plano-linha pd-rodape">
            <p aria-live="polite">{filtered.length} {filtered.length === 1 ? 'produto' : 'produtos'}</p>
            <p><Link to="/budgets/new">Criar orçamento</Link></p>
          </footer>
        </>
      )}
    </section>
  );
}
