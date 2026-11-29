import prisma from '../src/db';

async function seedSoftCalendar() {
  console.log('Seeding soft cover calendar materials and templates...');

  // 1. Ensure masterprice items exist
  const existingBoxboard = await prisma.masterprice.findFirst({
    where: { item_name: 'Хайрцагны цаас 300гр A0 (889x1194)' }
  });
  if (!existingBoxboard) {
    await prisma.masterprice.create({
      data: {
        item_name: 'Хайрцагны цаас 300гр A0 (889x1194)',
        category: 'Цаас',
        unit_cost: 1430,
        is_pricing: true
      }
    });
    console.log('Created Хайрцагны цаас 300гр A0 in masterprice');
  }

  const existingWire716 = await prisma.masterprice.findFirst({
    where: { item_name: 'Нуруу 7/16 0.5, Хятад, 7/16' }
  });
  if (!existingWire716) {
    await prisma.masterprice.create({
      data: {
        item_name: 'Нуруу 7/16 0.5, Хятад, 7/16',
        category: 'Материал',
        unit_cost: 10,
        is_pricing: true
      }
    });
    console.log('Created Нуруу 7/16 0.5 in masterprice');
  }

  // 2. Seed Template 1: Ширээний календарь А5 (Зөөлөн суурьтай 300гр, 26 нүүр, Спираль)
  const t1Name = 'Ширээний календарь А5 (Зөөлөн суурьтай 300гр, 26 нүүр, Спираль)';
  const t1Data = {
    template_name: t1Name,
    category: 'Календар',
    binding_type: 'Зөөлөн суурьтай',
    size: 'A5',
    cover_color: '4+0',
    inner_color: '4+4',
    total_pages: 26,
    needs_design: false,
    notes: 'Зөөлөн суурьтай (300гр хайрцагны цаасан суурь, картонГҮЙ, хатуу хавтасны ажиллагааГҮЙ)',
    order_data: {
      category: 'Календар',
      binding_type: 'Зөөлөн суурьтай',
      size: 'A5',
      total_qty: 100,
      total_pages: 26,
      cover_color: '4+0',
      inner_color: '4+4',
      specifications: {
        category: 'Календар',
        binding_type: 'Зөөлөн суурьтай',
        size: 'A5',
        total_pages: 26,
        cover_color: '4+0',
        inner_color: '4+4'
      },
      materials: [
        {
          material_name: 'Мат цаас 250гр A0 (889x1194)',
          size: 'A0',
          print_size: 'B2',
          press_sheet: '1.0',
          divide_by: 2,
          base_qty: 100,
          extra_qty: 100,
          total_qty: 200,
          sheet_qty: 100,
          unit_cost: 1400,
          notes: 'Дотор хуудас (250гр матт)',
          is_cover: false
        },
        {
          material_name: 'Хайрцагны цаас 300гр A0 (889x1194)',
          size: 'A0',
          print_size: 'A2',
          press_sheet: '1.0',
          divide_by: 4,
          base_qty: 100,
          extra_qty: 100,
          total_qty: 200,
          sheet_qty: 50,
          unit_cost: 1430,
          notes: 'Зөөлөн суурь (Хайрцагны цаас 300гр)',
          is_cover: false
        },
        {
          material_name: 'Нуруу Хятад 5/16',
          size: '',
          print_size: '',
          press_sheet: '—',
          divide_by: 1,
          base_qty: 2500,
          extra_qty: 0,
          total_qty: 2500,
          sheet_qty: 2500,
          unit_cost: 5,
          notes: 'Спираль нуруу (25 нүх)',
          is_cover: false
        }
      ],
      operations: [
        { operation_name: 'Хэвлэх (4 өнгө)', qty: 200, unit_cost: 0, is_pricing: false, production_stage: 'PRESS', notes: 'Офсет хэвлэх' },
        { operation_name: 'Шалгах', qty: 200, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Хуудас шалгах' },
        { operation_name: 'Огтлоо (Дунд)', qty: 1, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Огтлох' },
        { operation_name: 'Цуглуулга', qty: 200, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Цуглуулга' },
        { operation_name: 'Спираль дарагч', qty: 100, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Төмөр спиралиар үдэх' },
        { operation_name: 'Чанарын эцсийн хяналт', qty: 100, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Эцсийн хяналт' }
      ]
    }
  };

  const existingT1 = await prisma.producttemplate.findFirst({ where: { template_name: t1Name } });
  if (existingT1) {
    await prisma.producttemplate.update({ where: { id: existingT1.id }, data: t1Data });
    console.log('Updated template 1');
  } else {
    await prisma.producttemplate.create({ data: t1Data });
    console.log('Created template 1');
  }

  // 3. Seed Template 2: Ханын календарь А3 (13 нүүр, 250гр матт, Спираль үдээстэй, Зөөлөн)
  const t2Name = 'Ханын календарь А3 (13 нүүр, 250гр матт, Спираль үдээстэй, Зөөлөн)';
  const t2Data = {
    template_name: t2Name,
    category: 'Календар',
    binding_type: 'Зөөлөн хавтастай',
    size: 'A3',
    cover_color: '4+0',
    inner_color: '4+4',
    total_pages: 13,
    needs_design: false,
    notes: 'Ханын зөөлөн календарь (A3 13 нүүр, өлгүүртэй спираль нуруу 7/16, суурьГҮЙ, картонГҮЙ)',
    order_data: {
      category: 'Календар',
      binding_type: 'Зөөлөн хавтастай',
      size: 'A3',
      total_qty: 200,
      total_pages: 13,
      cover_color: '4+0',
      inner_color: '4+4',
      specifications: {
        category: 'Календар',
        binding_type: 'Зөөлөн хавтастай',
        size: 'A3',
        total_pages: 13,
        cover_color: '4+0',
        inner_color: '4+4'
      },
      materials: [
        {
          material_name: 'Мат цаас 250гр A0 (889x1194)',
          size: 'A0',
          print_size: 'A2',
          press_sheet: '6.0',
          divide_by: 4,
          base_qty: 200,
          extra_qty: 100,
          total_qty: 1800,
          sheet_qty: 450,
          unit_cost: 1400,
          notes: 'Дотор хуудаснууд (A2 дээр 2ш A3)',
          is_cover: false
        },
        {
          material_name: 'Мат цаас 250гр A0 (889x1194)',
          size: 'A0',
          print_size: 'A2',
          press_sheet: '1.0',
          divide_by: 4,
          base_qty: 100,
          extra_qty: 100,
          total_qty: 200,
          sheet_qty: 50,
          unit_cost: 1400,
          notes: 'Хавтас хуудас (A2 дээр 2ш A3)',
          is_cover: true
        },
        {
          material_name: 'Нуруу 7/16 0.5, Хятад, 7/16',
          size: '',
          print_size: '',
          press_sheet: '—',
          divide_by: 1,
          base_qty: 4800,
          extra_qty: 0,
          total_qty: 4800,
          sheet_qty: 4800,
          unit_cost: 10,
          notes: 'Спираль нуруу (24 нүх, өлгүүртэй)',
          is_cover: false
        }
      ],
      operations: [
        { operation_name: 'Хэвлэх (4 өнгө)', qty: 1300, unit_cost: 0, is_pricing: false, production_stage: 'PRESS', notes: 'Офсет хэвлэх' },
        { operation_name: 'Шалгах', qty: 1300, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Хуудас шалгах' },
        { operation_name: 'Огтлоо (Жижиг)', qty: 1, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Огтлох' },
        { operation_name: 'Спираль дарагч', qty: 200, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Төмөр спиралиар үдэх' },
        { operation_name: 'Чанарын эцсийн хяналт', qty: 200, unit_cost: 0, is_pricing: false, production_stage: 'POST_PRESS', notes: 'Эцсийн хяналт' }
      ]
    }
  };

  const existingT2 = await prisma.producttemplate.findFirst({ where: { template_name: t2Name } });
  if (existingT2) {
    await prisma.producttemplate.update({ where: { id: existingT2.id }, data: t2Data });
    console.log('Updated template 2');
  } else {
    await prisma.producttemplate.create({ data: t2Data });
    console.log('Created template 2');
  }

  console.log('Seeding finished successfully.');
}

seedSoftCalendar().catch(console.error).finally(() => process.exit(0));
