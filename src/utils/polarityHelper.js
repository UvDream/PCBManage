/**
 * Classify a PCB component's polarity / orientation requirement for soldering guidance.
 */
export function getComponentPolarityInfo(comp) {
  if (!comp) {
    return { level: 'nonpolar', shortTag: '无极性', title: '无极性器件', guide: '', pinHints: [] };
  }

  const des = (comp.designator || '').toUpperCase();
  const fp = (comp.footprint || '').toUpperCase();
  const name = (comp.name || '').toUpperCase();
  const cat = (comp.lcscDetail?.catalogName || '').toUpperCase();
  const polProp = (comp.other?.['Polarity type'] || '').trim();
  const pins = Array.isArray(comp.pins) ? comp.pins : [];

  const pin1 = pins.find((p) => String(p.num) === '1') || pins[0];
  const pin2 = pins.find((p) => String(p.num) === '2') || pins[1];
  const pinHints = [];
  if (pin1?.net) pinHints.push(`1脚网络: ${pin1.net}`);
  if (pin2?.net) pinHints.push(`2脚网络: ${pin2.net}`);

  // 1. Polarized Capacitors (Electrolytic, Polymer, Tantalum)
  if (
    polProp === '有极性' ||
    fp.includes('CAP-SMD_BD') ||
    fp.includes('CAP-TH_BD') ||
    cat.includes('ELECTROLYTIC') ||
    cat.includes('POLYMER') ||
    cat.includes('TANTALUM')
  ) {
    return {
      level: 'polar',
      shortTag: '正负极',
      title: '⚠️ 必须区分正负极（极性电容）',
      guide: '壳体带色块 / 斜角 / 丝印阴影填充一侧为负极（-），另一侧或长脚为正极（+），焊反会鼓包损坏。',
      pinHints,
      pin1Label: '+',
      pin2Label: '-',
    };
  }

  // 2. LEDs
  if (des.startsWith('LED') || fp.includes('LED') || cat.includes('LED INDICATION')) {
    return {
      level: 'polar',
      shortTag: '正负极',
      title: '⚠️ 必须区分正负极（发光二极管 LED）',
      guide: '贴片 LED 背面绿点 / 缺口 / T字横杠指向负极（K），直插长脚为正极（A），焊反不会亮。',
      pinHints,
      pin1Label: 'K(-)',
      pin2Label: 'A(+)',
    };
  }

  // 3. Diodes / Zener / Schottky / Unidirectional TVS
  const isBidirectionalTvs = name.includes('双向') || (comp.other?.Description || '').includes('双向');
  if (
    !isBidirectionalTvs &&
    (des.startsWith('D') ||
      cat.includes('DIODE') ||
      fp.startsWith('SOD-') ||
      fp.startsWith('SMA') ||
      fp.startsWith('SMB') ||
      fp.startsWith('SMC') ||
      fp.startsWith('TO-277'))
  ) {
    return {
      level: 'polar',
      shortTag: '正负极',
      title: '⚠️ 必须区分正负极（二极管 / TVS / 稳压管）',
      guide: '管体带白色/灰色色环一端为负极（K），请严格对齐 PCB 丝印框的竖线/缺口方向焊接。',
      pinHints,
      pin1Label: '1',
      pin2Label: '2',
    };
  }

  // 4. ICs / Microcontrollers / Drivers / Op-Amps / Regulators
  if (
    des.startsWith('U') ||
    fp.includes('SOP') ||
    fp.includes('QFN') ||
    fp.includes('DFN') ||
    fp.includes('SOT-23-5') ||
    fp.includes('SOT-23-6') ||
    fp.includes('TSOT-23') ||
    cat.includes('MICROCONTROLLER') ||
    cat.includes('REGULATOR') ||
    cat.includes('DRIVER') ||
    cat.includes('AMPLIFIER')
  ) {
    return {
      level: 'pin1',
      shortTag: '对齐1脚',
      title: '🧭 必须对齐 1 脚方向（芯片 IC）',
      guide: '芯片表面圆点 / 凹坑 / 斜边必须对齐 PCB 丝印上的 1 脚（Pin 1）标记，焊反通电会烧毁芯片。',
      pinHints,
      pin1Label: '1',
    };
  }

  // 5. Transistors / MOSFETs
  if (des.startsWith('Q') || cat.includes('MOSFET') || cat.includes('FET') || fp.startsWith('TO-252') || fp.startsWith('SOT-23')) {
    return {
      level: 'pin1',
      shortTag: '引脚方向',
      title: '🧭 注意引脚方向（MOS管 / 三极管）',
      guide: '请按封装散热背板或丝印外框方向贴装，确保 G / D / S 引脚与焊盘一一对应。',
      pinHints,
      pin1Label: '1',
    };
  }

  // 6. Connectors / Headers
  if (des.startsWith('J') || des.startsWith('CN') || fp.includes('CONN') || fp.includes('HDR') || cat.includes('HEADER')) {
    return {
      level: 'pin1',
      shortTag: '防呆朝向',
      title: '🧭 注意插口朝向（接插件 / 排针）',
      guide: '注意防呆卡扣/缺口朝向（通常缺口朝向板外侧或对齐丝印开口），避免插头无法插入或反插。',
      pinHints,
      pin1Label: '1',
    };
  }

  // 7. Non-polar (Resistors, MLCC, Inductors, Fuses, NTC, Bidirectional TVS)
  return {
    level: 'nonpolar',
    shortTag: '无极性',
    title: '无正负极区分',
    guide: '常规贴片电阻、陶瓷电容、保险丝或普通电感无正负极之分，两脚任意方向焊接即可。',
    pinHints: [],
  };
}
