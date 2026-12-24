import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Box,
  Columns2,
  FolderHeart,
  FolderPlus,
  Link2,
  MapPin,
  Pencil,
  Ruler,
  Trash2,
} from 'lucide-react';
import type { Place } from '../types';
import {
  DEFAULT_PROJECT_NAME,
  MAX_NAME_LENGTH,
  artifactKind,
  defaultProjectId,
  formatSavedDate,
  itemSummary,
  type Project,
  type ProjectItem,
  type ProjectTarget,
} from '../lib/projects';
import { Modal, ModalClose } from './Modal';
import { NEW_PROJECT, ProjectPicker } from './ProjectPicker';

interface ProjectsModalProps {
  open: boolean;
  onClose(): void;
  projects: Project[];
  place: Place;
  onSaveView(name: string, target: ProjectTarget, download: boolean): void;
  onOpenItem(item: ProjectItem): void;
  onCopyItemLink(item: ProjectItem): Promise<boolean>;
  onCreateProject(name: string): void;
  onRenameProject(projectId: string, name: string): void;
  onDeleteProject(projectId: string): void;
  onDeleteItem(projectId: string, itemId: string): void;
}

/**
 * Projects, like folders of saved artifacts: a location, a measurement or a map comparison.
 * Save the current view, reopen an artifact, copy a share link, rename or delete.
 */
export function ProjectsModal({
  open,
  onClose,
  projects,
  place,
  onSaveView,
  onOpenItem,
  onCopyItemLink,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onDeleteItem,
}: ProjectsModalProps) {
  const [viewName, setViewName] = useState(place.name);
  const [viewSelectedId, setViewSelectedId] = useState('');
  const [viewNewName, setViewNewName] = useState(DEFAULT_PROJECT_NAME);
  const [viewDownload, setViewDownload] = useState(true);
  const [startingNew, setStartingNew] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmProjectId, setConfirmProjectId] = useState<string | null>(null);
  const [confirmItemId, setConfirmItemId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;

  // Start fresh each time the window opens.
  useEffect(() => {
    if (!open) return;
    setViewName(place.name);
    setViewSelectedId(defaultProjectId(projectsRef.current));
    setViewNewName(DEFAULT_PROJECT_NAME);
    setViewDownload(true);
    setStartingNew(false);
    setNewProjectName('');
    setRenamingId(null);
    setConfirmProjectId(null);
    setConfirmItemId(null);
    setCopiedId(null);
  }, [open, place.name]);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const itemCount = projects.reduce((sum, project) => sum + project.items.length, 0);
  const creatingProject = projects.length === 0 || viewSelectedId === NEW_PROJECT;
  const canSaveView = viewName.trim().length > 0 && (!creatingProject || viewNewName.trim().length > 0);

  const handleSaveView = (event: FormEvent) => {
    event.preventDefault();
    if (!canSaveView) return;
    const target: ProjectTarget = creatingProject
      ? { newProjectName: viewNewName.trim() || DEFAULT_PROJECT_NAME }
      : { projectId: viewSelectedId };
    onSaveView(viewName.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH), target, viewDownload);
    setViewName(place.name);
  };

  const handleNewProject = (event: FormEvent) => {
    event.preventDefault();
    const name = newProjectName.replace(/\s+/g, ' ').trim();
    if (!name) return;
    onCreateProject(name);
    setNewProjectName('');
    setStartingNew(false);
  };

  const startRename = (project: Project) => {
    setRenamingId(project.id);
    setRenameValue(project.name);
    setConfirmProjectId(null);
  };

  const handleRename = (event: FormEvent, projectId: string) => {
    event.preventDefault();
    const name = renameValue.replace(/\s+/g, ' ').trim();
    if (!name) return;
    onRenameProject(projectId, name);
    setRenamingId(null);
  };

  const handleCopy = async (item: ProjectItem) => {
    const ok = await onCopyItemLink(item);
    if (!ok) return;
    setCopiedId(item.id);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <Modal open={open} onClose={onClose} label="Projects and artifacts" size="lg">
      <ModalClose onClose={onClose} autoFocus={false} />
      <div className="modal-scroll">
        <p className="modal-eyebrow">
          Projects · {itemCount === 1 ? '1 saved artifact' : `${itemCount} saved artifacts`}
        </p>
        <h2 className="modal-title">Projects and artifacts</h2>
        <p className="modal-lede">
          An artifact is a saved location, a measurement or a map comparison. Save one here, then come
          back to it later. Everything stays in this browser. Copy a link to share an artifact and
          reopen the same map somewhere else.
        </p>

        <section className="pj-saveview" aria-label="Save this location">
          <div className="pj-saveview__text">
            <h3>Save this location</h3>
            <p>
              Keeps <strong>{place.name}</strong> with the current surface, height colours, 2D or 3D
              view and area size.
            </p>
          </div>
          <form className="pj-saveview__form" onSubmit={handleSaveView}>
            <label className="pj-field" htmlFor="save-view-name">
              <span>Name</span>
              <input
                id="save-view-name"
                type="text"
                value={viewName}
                maxLength={MAX_NAME_LENGTH}
                placeholder="Name this location"
                autoComplete="off"
                data-autofocus
                onChange={(e) => setViewName(e.target.value)}
              />
            </label>
            <ProjectPicker
              projects={projects}
              selectedId={viewSelectedId}
              newName={viewNewName}
              onSelect={setViewSelectedId}
              onNewName={setViewNewName}
              idPrefix="save-view"
            />
            <label className="pj-check" htmlFor="save-view-download">
              <input
                id="save-view-download"
                type="checkbox"
                checked={viewDownload}
                onChange={(e) => setViewDownload(e.target.checked)}
              />
              <span>
                <strong>Download this area too</strong>
                <small>Keeps the heights and map images of this section on this device for 2D, height colours and 3D.</small>
              </span>
            </label>
            <button type="submit" className="btn-primary" disabled={!canSaveView}>
              <BookmarkPlus size={15} aria-hidden="true" />
              <span>Save location</span>
            </button>
          </form>
        </section>

        <div className="pj-list-head">
          <h3>Saved artifacts</h3>
          {startingNew ? (
            <form className="pj-newproject" onSubmit={handleNewProject}>
              <input
                type="text"
                value={newProjectName}
                maxLength={MAX_NAME_LENGTH}
                placeholder="Project name"
                aria-label="New project name"
                autoComplete="off"
                data-autofocus
                onChange={(e) => setNewProjectName(e.target.value)}
              />
              <button type="submit" className="btn-primary btn-small" disabled={!newProjectName.trim()}>
                Add project
              </button>
              <button type="button" className="btn-quiet btn-small" onClick={() => setStartingNew(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button type="button" className="pj-new-btn" onClick={() => setStartingNew(true)}>
              <FolderPlus size={15} aria-hidden="true" />
              <span>New project</span>
            </button>
          )}
        </div>

        {projects.length === 0 ? (
          <div className="pj-empty">
            <FolderHeart size={26} aria-hidden="true" />
            <strong>No projects yet</strong>
            <p>
              Save this location above. To save a measurement, open <strong>Measure</strong> on the
              map, draw a spot, line or area, then press <strong>Save</strong>. To save a map
              comparison, open <strong>Compare</strong>, set the two surfaces, then press{' '}
              <strong>Save</strong>.
            </p>
          </div>
        ) : (
          <div className="pj-projects">
            {projects.map((project) => {
              const renaming = renamingId === project.id;
              const confirmingProject = confirmProjectId === project.id;
              return (
                <section key={project.id} className="pj-card" aria-label={project.name}>
                  <header className="pj-card__head">
                    {renaming ? (
                      <form className="pj-rename" onSubmit={(e) => handleRename(e, project.id)}>
                        <input
                          type="text"
                          value={renameValue}
                          maxLength={MAX_NAME_LENGTH}
                          aria-label="Project name"
                          autoComplete="off"
                          data-autofocus
                          onChange={(e) => setRenameValue(e.target.value)}
                        />
                        <button type="submit" className="btn-primary btn-small" disabled={!renameValue.trim()}>
                          Save
                        </button>
                        <button type="button" className="btn-quiet btn-small" onClick={() => setRenamingId(null)}>
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className="pj-card__title">
                          <FolderHeart size={16} aria-hidden="true" />
                          <strong>{project.name}</strong>
                          <small>
                            {project.items.length === 1 ? '1 artifact' : `${project.items.length} artifacts`}
                          </small>
                        </span>
                        <span className="pj-card__tools">
                          <button
                            type="button"
                            className="pj-tool"
                            onClick={() => startRename(project)}
                            aria-label={`Rename ${project.name}`}
                            title="Rename project"
                          >
                            <Pencil size={13} aria-hidden="true" />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            className="pj-tool pj-tool--danger"
                            onClick={() => {
                              setConfirmProjectId(confirmingProject ? null : project.id);
                              setConfirmItemId(null);
                            }}
                            aria-label={`Delete ${project.name}`}
                            title="Delete project"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </span>
                      </>
                    )}
                  </header>

                  {confirmingProject && (
                    <div className="pj-confirm" role="group" aria-label="Confirm delete project">
                      <span>
                        {project.items.length === 0
                          ? `Delete “${project.name}”? This cannot be undone.`
                          : `Delete “${project.name}” and ${
                              project.items.length === 1 ? 'its 1 artifact' : `its ${project.items.length} artifacts`
                            }? This cannot be undone.`}
                      </span>
                      <span className="pj-confirm__acts">
                        <button
                          type="button"
                          className="pj-tool pj-tool--danger-solid"
                          onClick={() => {
                            onDeleteProject(project.id);
                            setConfirmProjectId(null);
                            if (viewSelectedId === project.id) {
                              setViewSelectedId(defaultProjectId(projects.filter((p) => p.id !== project.id)));
                            }
                          }}
                        >
                          Delete project
                        </button>
                        <button type="button" className="pj-tool" onClick={() => setConfirmProjectId(null)}>
                          Keep it
                        </button>
                      </span>
                    </div>
                  )}

                  {project.items.length === 0 ? (
                    <p className="pj-card__empty">
                      Nothing saved in this project yet. Use “Save this location” above, or Measure → Save
                      on the map.
                    </p>
                  ) : (
                    <ul className="pj-items">
                      {project.items.map((item) => {
                        const kind = artifactKind(item);
                        const confirmingItem = confirmItemId === item.id;
                        const copied = copiedId === item.id;
                        const date = formatSavedDate(item.createdAt);
                        return (
                          <li key={item.id} className="pj-item">
                            <span
                              className={`pj-item__icon ${kind === 'measure' ? 'pj-item__icon--measure' : ''}`}
                              aria-hidden="true"
                            >
                              {kind === 'measure' ? (
                                <Ruler size={16} />
                              ) : kind === 'compare' ? (
                                <Columns2 size={16} />
                              ) : item.view.view3d ? (
                                <Box size={16} />
                              ) : (
                                <MapPin size={16} />
                              )}
                            </span>
                            <span className="pj-item__text">
                              <strong>{item.name}</strong>
                              <small>
                                {itemSummary(item)}
                                {date ? ` · ${date}` : ''}
                              </small>
                            </span>
                            <span className="pj-item__acts">
                              {confirmingItem ? (
                                <>
                                  <button
                                    type="button"
                                    className="pj-tool pj-tool--danger-solid"
                                    onClick={() => {
                                      onDeleteItem(project.id, item.id);
                                      setConfirmItemId(null);
                                    }}
                                  >
                                    Remove
                                  </button>
                                  <button type="button" className="pj-tool" onClick={() => setConfirmItemId(null)}>
                                    Keep
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="pj-tool pj-tool--open"
                                    onClick={() => onOpenItem(item)}
                                    aria-label={`Open ${item.name}`}
                                  >
                                    <ArrowUpRight size={14} aria-hidden="true" />
                                    <span>Open</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="pj-tool"
                                    onClick={() => void handleCopy(item)}
                                    aria-label={`Copy link to ${item.name}`}
                                    title="Copy a link that reopens this artifact"
                                  >
                                    {copied ? <CheckIcon /> : <Link2 size={14} aria-hidden="true" />}
                                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="pj-tool pj-tool--danger pj-tool--icon"
                                    onClick={() => setConfirmItemId(item.id)}
                                    aria-label={`Remove ${item.name}`}
                                    title="Remove artifact"
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
