import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BookmarkPlus } from 'lucide-react';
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

interface SaveMeasurementModalProps {
  open: boolean;
  defaultName: string;
  projects: Project[];
  onClose(): void;
  onSave(name: string, target: ProjectTarget): void;
}

/** Ask for a name and a project before a measurement is saved. */
export function SaveMeasurementModal({
  open,
  defaultName,
  projects,
  onClose,
  onSave,
}: SaveMeasurementModalProps) {
  const [name, setName] = useState(defaultName);
  const [selectedId, setSelectedId] = useState('');
  const [newName, setNewName] = useState(DEFAULT_PROJECT_NAME);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  // Start fresh each time the window opens.
  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setSelectedId(defaultProjectId(projectsRef.current));
    setNewName(DEFAULT_PROJECT_NAME);
  }, [open, defaultName]);

  const creating = projects.length === 0 || selectedId === NEW_PROJECT;
  const canSave = name.trim().length > 0 && (!creating || newName.trim().length > 0);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    const target: ProjectTarget = creating
      ? { newProjectName: sanitizeName(newName, DEFAULT_PROJECT_NAME) }
      : { projectId: selectedId };
    onSave(sanitizeName(name, 'Saved measurement'), target);
  };

  return (
    <Modal open={open} onClose={onClose} label="Save measurement" size="sm">
      <ModalClose onClose={onClose} autoFocus={false} />
      <form className="modal-scroll pj-form-modal" onSubmit={handleSubmit}>
        <p className="modal-eyebrow">Projects</p>
        <h2 className="modal-title modal-title--small">Save this measurement</h2>
        <p className="modal-lede modal-lede--small">
          Keep it in a project so you can open it again later. You can copy a link to share it from
          Projects, or with the Link button.
        </p>
        <label className="pj-field" htmlFor="save-measure-name">
          <span>Name</span>
          <input
            id="save-measure-name"
            type="text"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            placeholder="Name this measurement"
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
