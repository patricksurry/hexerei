import type React from 'react';
import { forwardRef, useImperativeHandle, useRef } from 'react';
import './CommandBar.css';

interface CommandBarProps {
  value?: string;
  onChange?: (value: string) => void;
  onClear?: () => void;
  onSubmit?: (value: string) => void;
  error?: string;
  gotoSuggestions?: { label: string; index: number }[];
  placeholder?: string;
}

export interface CommandBarRef {
  focus: () => void;
  blur: () => void;
}

const SEARCH_KEYS = ['terrain', 'label', 'id', 'at', 'tags'];

const COMMANDS = [
  { label: 'new', description: 'Create new map' },
  { label: 'open', description: 'Open map file' },
  { label: 'save', description: 'Save map as YAML' },
  { label: 'zoom fit', description: 'Reset viewport' },
  { label: 'clear', description: 'Clear selection' },
  { label: 'shortcuts', description: 'Show keyboard shortcuts' },
  { label: 'theme sandtable', description: 'Sand table theme' },
  { label: 'theme classic', description: 'Classic theme' },
];

export const CommandBar = forwardRef<CommandBarRef, CommandBarProps>(
  ({ value = '', onChange, onClear, onSubmit, error, gotoSuggestions, placeholder }, ref) => {
    const inputRef = useRef<HTMLInputElement>(null);

    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      blur: () => inputRef.current?.blur(),
    }));

    const getMode = (val: string) => {
      if (val.startsWith('>')) return 'command';
      if (val.startsWith('/')) return 'search';
      if (val.startsWith('@')) return 'goto';
      return 'path';
    };

    const mode = getMode(value);
    const showKeyDropdown = mode === 'search' && !value.includes(':');
    const showGotoDropdown = mode === 'goto' && gotoSuggestions && gotoSuggestions.length > 0;

    const commandQuery = mode === 'command' ? value.substring(1).trim().toLowerCase() : '';
    const filteredCommands =
      mode === 'command' && commandQuery
        ? COMMANDS.filter((c) => c.label.startsWith(commandQuery))
        : COMMANDS;
    const isExactMatch =
      filteredCommands.length === 1 && filteredCommands[0].label === commandQuery;
    const showCommandDropdown = mode === 'command' && filteredCommands.length > 0 && !isExactMatch;

    const renderTokens = () => {
      // Simple tokenizer for HexPath
      // Atoms (coordinates): accent-hex/edge/vertex
      // Operators (+ - , ; !): text-secondary
      // Keywords (@all): text-primary font-bold

      if (mode !== 'path') return value;

      const tokens = value.split(/(\s+|[,;!+-])/);
      let offset = 0;
      return tokens.map((token) => {
        if (!token) return null;
        const key = `${offset}:${token}`;
        offset += token.length;
        if (/\s+/.test(token)) return <span key={key}>{token}</span>;
        if ([',', ';', '!', '+', '-'].includes(token))
          return (
            <span key={key} style={{ color: 'var(--text-secondary)' }}>
              {token}
            </span>
          );
        if (token === '@all')
          return (
            <span key={key} style={{ color: 'var(--text-primary)', fontWeight: 'bold' }}>
              {token}
            </span>
          );

        // Determine atom type
        let color = 'var(--accent-hex)';
        if (token.includes('/')) color = 'var(--accent-edge)';
        if (token.includes('.')) color = 'var(--accent-vertex)';
        if (token.includes('@')) color = 'var(--accent-edge)'; // Approximate

        return (
          <span key={key} style={{ color }}>
            {token}
          </span>
        );
      });
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClear?.();
        inputRef.current?.blur();
      } else if (e.key === 'Enter') {
        onSubmit?.(value);
      }
    };

    return (
      <div className="command-bar-wrapper">
        <div className={`command-bar ${error ? 'has-error' : ''}`}>
          <div className={`mode-badge mode-${mode}`}>{mode.toUpperCase()}</div>
          <div className="command-input-container">
            <div className="command-input-overlay font-mono">{renderTokens()}</div>
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label="command"
              aria-expanded={
                showKeyDropdown || showGotoDropdown || showCommandDropdown ? 'true' : 'false'
              }
              aria-haspopup="listbox"
              autoComplete="off"
              spellCheck="false"
              value={value}
              onChange={(e) => onChange?.(e.target.value)}
              onKeyDown={handleKeyDown}
              className="command-input font-mono"
              placeholder={
                placeholder || 'Type a HexPath, or > for commands, / to search, @ to jump…'
              }
            />
          </div>
        </div>
        {showKeyDropdown && (
          <div className="command-dropdown" role="listbox">
            {SEARCH_KEYS.map((key) => (
              <div
                key={key}
                role="option"
                tabIndex={0}
                aria-selected={false}
                className="command-dropdown-item"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    onChange?.(`/${key}:`);
                  }
                }}
                onClick={() => onChange?.(`/${key}:`)}
              >
                {key}
              </div>
            ))}
          </div>
        )}
        {showGotoDropdown && (
          <div className="command-dropdown" role="listbox">
            {gotoSuggestions?.map((s) => (
              <div
                key={s.index}
                role="option"
                tabIndex={0}
                aria-selected={false}
                className="command-dropdown-item"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    onSubmit?.(`@${s.label}`);
                  }
                }}
                onClick={() => onSubmit?.(`@${s.label}`)}
              >
                {s.label}
              </div>
            ))}
          </div>
        )}
        {showCommandDropdown && (
          <div className="command-dropdown" role="listbox">
            {filteredCommands.map((cmd) => (
              <div
                key={cmd.label}
                role="option"
                tabIndex={0}
                aria-selected={false}
                className="command-dropdown-item"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    onChange?.(`>${cmd.label}`);
                  }
                }}
                onClick={() => onChange?.(`>${cmd.label}`)}
              >
                <span>{cmd.label}</span>
                <span className="command-hint">{cmd.description}</span>
              </div>
            ))}
          </div>
        )}
        {error && <div className="command-error-message">{error}</div>}
      </div>
    );
  }
);

CommandBar.displayName = 'CommandBar';
