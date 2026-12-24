import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookmarkPlus, Download } from 'lucide-react';
import {
  DEFAULT_PROJECT_NAME,
  MAX_NAME_LENGTH,
  defaultProjectId,
  sanitizeName,
  type Project,
  type ProjectTarget,
} from '../lib/projects';
import { Modal, ModalClose } from './Modal';
import { NEW_PROJECT, ProjectPicker } from './ProjectPicker';

export type SaveArtifactKind = 'measure' | 'compare';

interface SaveArtifactModalProps {
  open: boolean;
  kind: SaveArtifactKind;
  defaultName: string;
  projects: Project[];
  onClose(): void;
  onSave(name: string, target: ProjectTarget, download: boolean): void;
}

const COPY: Record<SaveArtifactKind, { title: string; lede: string; placeholder: string; fallback: string }> = {
  measure: {
    title: 'Save this measurement',
    lede: 'Keep it in a project so you can open it again later. You can copy a link to share it from Projects, or with the Link button.',
    placeholder: 'Name this measurement',
    fallback: 'Saved measurement',
  },
  compare: {
    title: 'Save this map comparison',
    lede: 'Keep these two map types side by side so you can reopen the same comparison later. You can copy a link to share it from Projects.',
    placeholder: 'Name this comparison',
    fallback: 'Saved comparison',
  },
};

/** Ask for a name and a project before a measurement or map comparison is saved. */
export function SaveArtifactModal({
  open,
  kind,
  defaultName,
  projects,
  onClose,
  onSave,
}: SaveArtifactModalProps) {
  const [name, setName] = useState(defaultName);
  const [selectedId, setSelectedId] = useState('');
  const [newName, setNewName] = useState(DEFAULT_PROJECT_NAME);
  const [download, setDownload] = useState(true);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const copy = COPY[kind];

  // Start fresh each time the window opens.
  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setSelectedId(defaultProjectId(projectsRef.current));
    setNewName(DEFAULT_PROJECT_NAME);
    setDownload(true);
  }, [open, defaultName]);

  const creating = projects.length === 0 || selectedId === NEW_PROJECT;
  const canSave = name.trim().length > 0 && (!creating || newName.trim().length > 0);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const target: ProjectTarget = creating
      ? { newProjectName: sanitizeName(newName, DEFAULT_PROJECT_NAME) }
      : { projectId: selectedId };
    onSave(sanitizeName(name, copy.fallback), target, download);
  };

  return (
    <Modal open={open} onClose={onClose} label={copy.title} size="sm">
      <ModalClose onClose={onClose} autoFocus={false} />
      <form className="modal-scroll pj-form-modal" onSubmit={handleSubmit}>
        <p className="modal-eyebrow">Projects · Artifact</p>
        <h2 className="modal-title modal-title--small">{copy.title}</h2>
        <p className="modal-lede modal-lede--small">{copy.lede}</p>
        <label className="pj-field" htmlFor="save-measure-name">
          <span>Name</span>
          <input
            id="save-measure-name"
            type="text"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            placeholder={copy.placeholder}
            autoComplete="off"
            data-autofocus
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <ProjectPicker
          projects={projects}
          selectedId={selectedId}
          newName={newName}
          onSelect={setSelectedId}
          onNewName={setNewName}
          idPrefix="save-measure"
        />
        <label className="pj-check" htmlFor="save-measure-download">
          <input
            id="save-measure-download"
            type="checkbox"
            checked={download}
            onChange={(e) => setDownload(e.target.checked)}
          />
          <span>
            <strong>
              <Download size={12} aria-hidden="true" style={{ verticalAlign: '-1px', marginRight: 4 }} />
              Download this area too
            </strong>
            <small>
              Keeps the official heights and the map images (aerial, LiDAR, historical) of this
              section on this device. Its 2D map, height colours and 3D land open faster later and
              work offline.
            </small>
          </span>
        </label>
        <div className="modal-actions pj-actions">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={!canSave}>
            <BookmarkPlus size={15} aria-hidden="true" />
            <span>Save</span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
