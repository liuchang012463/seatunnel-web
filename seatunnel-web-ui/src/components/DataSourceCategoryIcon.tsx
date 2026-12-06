import type { DataSourceCategory } from '@/constants/dataSourceTaxonomy';
import { Box, ChartNoAxesCombined, CodeXml, Database, Folder, Radio } from 'lucide-react';
import React from 'react';

const categoryIcons = { database: Database, analytics: ChartNoAxesCombined, queue: Radio, storage: Folder, api: CodeXml, other: Box };

export default function DataSourceCategoryIcon({ category, size = 16 }: {
  category: Pick<DataSourceCategory, 'icon'>;
  size?: number;
}) {
  const Icon = categoryIcons[category.icon];
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
