import { MAX_NAME_LENGTH, type Project } from '../lib/projects';

/** Value of the "new project" choice in a project picker. */
export const NEW_PROJECT = '__new';

interface ProjectPickerProps {
  projects: Project[];
  selectedId: string;
  newName: string;
  onSelect(id: string): void;
  onNewName(name: string): void;
  idPrefix: string;
}

/** Choose an existing project, or type a name for a new one. */
export function ProjectPicker({
  projects,
  selectedId,
  newName,
  onSelect,
  onNewName,
  idPrefix,
}: ProjectPickerProps) {
  const creating = projects.length === 0 || selectedId === NEW_PROJECT;
  return (
    <div className="pj-picker">
      {projects.length > 0 && (
        <label className="pj-field" htmlFor={`${idPrefix}-project`}>
          <span>Project</span>
          <select id={`${idPrefix}-project`} value={selectedId} onChange={(e) => onSelect(e.target.value)}>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
            <option value={NEW_PROJECT}>+ New project…</option>
          </select>
        </label>
      )}
      {creating && (
        <label className="pj-field" htmlFor={`${idPrefix}-new-project`}>
          <span>{projects.length === 0 ? 'Project name' : 'New project name'}</span>
          <input
            id={`${idPrefix}-new-project`}
            type="text"
            value={newName}
            maxLength={MAX_NAME_LENGTH}
            placeholder="My project"
            autoComplete="off"
            onChange={(e) => onNewName(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
