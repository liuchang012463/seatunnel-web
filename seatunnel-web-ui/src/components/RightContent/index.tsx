import { ApiOutlined, ReadOutlined } from '@ant-design/icons';
import { SelectLang as UmiSelectLang } from '@umijs/max';
import React from 'react';
import { history } from 'umi';

export type SiderTheme = 'light' | 'dark';

export const SelectLang: React.FC = () => {
  return (
    <UmiSelectLang
      style={{
        padding: 4,
      }}
    />
  );
};

export const Knowledge: React.FC = () => {
  return (
    <button
      type="button"
      aria-label="打开知识库"
      className="border-0 bg-transparent"
      style={{
        display: 'inline-flex',
        padding: '4px',
        fontSize: '18px',
        color: 'inherit',
        cursor: 'pointer',
      }}
      onClick={() => {
        history.push('/knowledge-management');
      }}
    >
      <ReadOutlined />
    </button>
  );
};

export const OpenAPI: React.FC = () => {
  return (
    <button
      type="button"
      aria-label="打开 OpenAPI"
      className="border-0 bg-transparent"
      style={{
        display: 'inline-flex',
        padding: '4px',
        fontSize: '18px',
        color: 'inherit',
        cursor: 'pointer',
      }}
      onClick={() => {
        history.push('/open-api');
      }}
    >
      <ApiOutlined />
    </button>
  );
};
