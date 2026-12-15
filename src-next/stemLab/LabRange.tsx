import type { InputHTMLAttributes } from 'react'
import styles from './LabRange.module.css'

/**
 * 줄기 시험판 막대(하니무스 12-15 「핸들러도 없고 손가락 인식면도 작고」).
 * 공용 RangeBar는 제품 화면이 같이 쓰니 건드리지 않고, 시험판에만 둥근 손잡이 + 높이 44px 닿는 면.
 */
export function LabRange({ value, min = 0, max = 100, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { value: number; min?: number; max?: number }) {
  const p = max > min ? ((value - min) / (max - min)) * 100 : 0
  return <input type="range" className={styles.range} value={value} min={min} max={max} style={{ ['--p' as string]: `${p}%` }} {...props} />
}
