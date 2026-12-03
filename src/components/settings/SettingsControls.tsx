import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { cn } from '@/utils/cn';

// ---------------------------------------------------------------------------
// Select - 下拉选择控件
// ---------------------------------------------------------------------------

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  /** 当前选中值 */
  value: string;
  /** 选项列表 */
  options: SelectOption[];
  /** 值变更回调 */
  onChange: (value: string) => void;
}

export function SettingsSelect({ value, options, onChange }: SelectProps) {
  return (
    <select className="settings-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------------------
// TextInput - 文本输入控件（带 debounce）
// ---------------------------------------------------------------------------

interface TextInputProps {
  /** 当前值 */
  value: string;
  /** 值变更回调 */
  onChange: (value: string) => void;
  /** 占位提示 */
  placeholder?: string;
}

export function SettingsTextInput({ value, onChange, placeholder }: TextInputProps) {
  const [localValue, setLocalValue] = useState(value);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  // 外部值变化时同步
  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  const handleChange = useCallback(
    (newValue: string) => {
      setLocalValue(newValue);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        onChange(newValue);
      }, 500);
    },
    [onChange],
  );

  // 清理定时器
  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  return (
    <input
      type="text"
      className="settings-text-input"
      value={localValue}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={() => {
        clearTimeout(timerRef.current);
        onChange(localValue);
      }}
      placeholder={placeholder}
    />
  );
}

// ---------------------------------------------------------------------------
// NumberInput - 数字输入控件（带加减按钮，支持小数步进）
// ---------------------------------------------------------------------------

interface NumberInputProps {
  /** 当前值 */
  value: number;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** 步进值，小数位数同时决定显示与取整精度 */
  step?: number;
  /** 值变更回调 */
  onChange: (value: number) => void;
  /** 显示的单位后缀 */
  suffix?: string;
}

/** 根据步进值推导小数位数，避免 0.1 + 0.05 之类的浮点误差 */
function getPrecision(step: number): number {
  const decimals = String(step).split('.')[1];
  return decimals ? decimals.length : 0;
}

export function SettingsNumberInput({
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix = '',
}: NumberInputProps) {
  const precision = getPrecision(step);
  const format = useCallback((v: number) => v.toFixed(precision), [precision]);
  const [localValue, setLocalValue] = useState(format(value));

  useEffect(() => {
    setLocalValue(format(value));
  }, [value, format]);

  // 输入框宽度按最长可能取值自适应，保证 1000、1.60 等不同位数都能完整显示
  const inputWidth = useMemo(() => {
    const maxChars = Math.max(format(min).length, format(max).length);
    return `calc(${maxChars}ch + 12px)`;
  }, [format, min, max]);

  const normalize = useCallback(
    (v: number) => Number(Math.min(max, Math.max(min, v)).toFixed(precision)),
    [min, max, precision],
  );

  const update = useCallback(
    (v: number) => {
      const next = normalize(v);
      // 越界被钳制后数值可能与当前值相同，需主动回写显示值
      setLocalValue(format(next));
      if (next !== value) onChange(next);
    },
    [normalize, format, onChange, value],
  );

  const commit = useCallback(
    (raw: string) => {
      const parsed = Number(raw.trim());
      if (raw.trim() === '' || Number.isNaN(parsed)) {
        setLocalValue(format(value));
        return;
      }
      update(parsed);
    },
    [update, format, value],
  );

  return (
    <div className="settings-number-input-wrapper">
      <button
        type="button"
        className="settings-number-btn"
        onClick={() => update(value - step)}
        disabled={value <= min}
        aria-label="减少"
      >
        -
      </button>
      <input
        type="text"
        inputMode="decimal"
        className="settings-number-input"
        style={{ width: inputWidth }}
        value={localValue}
        onChange={(e) => setLocalValue(e.target.value)}
        onBlur={() => commit(localValue)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit(localValue);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            update(value + step);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            update(value - step);
          }
        }}
      />
      {suffix && <span className="settings-number-suffix">{suffix}</span>}
      <button
        type="button"
        className="settings-number-btn"
        onClick={() => update(value + step)}
        disabled={value >= max}
        aria-label="增加"
      >
        +
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SegmentedControl - 分段控件
// ---------------------------------------------------------------------------

interface SegmentedOption {
  value: string;
  label: string;
}

interface SegmentedControlProps {
  /** 当前选中值 */
  value: string;
  /** 选项列表 */
  options: SegmentedOption[];
  /** 值变更回调 */
  onChange: (value: string) => void;
}

export function SettingsSegmentedControl({ value, options, onChange }: SegmentedControlProps) {
  return (
    <div className="settings-segmented">
      {options.map((opt) => (
        <button
          key={opt.value}
          className={cn('settings-segmented-item', value === opt.value && 'active')}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
