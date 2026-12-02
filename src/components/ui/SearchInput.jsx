import { forwardRef } from 'react'
import { SearchSm, XClose } from '@untitledui/icons'

const SF = { strokeWidth: 1.75, fill: 'none' }

const SearchInput = forwardRef(
  (
    {
      label,
      value = '',
      onChange,
      onSearch,
      onClear,
      onKeyDown,
      clearable = true,
      dismissKeyboardOnEnter = true,
      clearLabel = 'Clear',
      placeholder = '',
      ariaLabel,
      className = '',
      inputClassName = '',
      type = 'search',
      enterKeyHint = 'search',
      autoComplete = 'off',
      autoCorrect = 'off',
      autoCapitalize = 'none',
      spellCheck = false,
      disabled = false,
      ...props
    },
    ref
  ) => {
    const hasValue = String(value ?? '').length > 0

    const handleKeyDown = (e) => {
      onKeyDown?.(e)
      if (e.defaultPrevented) return
      if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
        e.preventDefault()
        onSearch?.(e.currentTarget.value)
        if (dismissKeyboardOnEnter) {
          e.currentTarget.blur()
        }
      }
    }

    const handleClear = () => {
      if (onClear) {
        onClear()
      } else {
        onChange?.({ target: { value: '' }, currentTarget: { value: '' } })
      }
      onSearch?.('')
    }

    return (
      <div className={`w-full min-w-0 ${className}`}>
        {label && (
          <label className="mb-2 block text-[13px] font-medium text-muted-foreground">
            {label}
          </label>
        )}
        <div className="relative w-full min-w-0">
          <SearchSm
            {...SF}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={ref}
            type={type}
            enterKeyHint={enterKeyHint}
            autoComplete={autoComplete}
            autoCorrect={autoCorrect}
            autoCapitalize={autoCapitalize}
            spellCheck={spellCheck}
            value={value}
            disabled={disabled}
            onChange={onChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label={ariaLabel || placeholder}
            className={`
              w-full min-w-0 max-w-full rounded-md border border-border bg-background py-2.5 pl-9
              ${hasValue && clearable && !disabled ? 'pr-9' : 'pr-3.5'}
              text-[16px] sm:text-[15px] text-foreground shadow-sm transition-all
              placeholder:text-muted-foreground/60
              focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40
              disabled:cursor-not-allowed disabled:opacity-60
              ${inputClassName}
            `}
            {...props}
          />
          {hasValue && clearable && !disabled && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClear}
              aria-label={clearLabel}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <XClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    )
  }
)

SearchInput.displayName = 'SearchInput'

export default SearchInput
