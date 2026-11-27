module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
    "./pages/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      // 桌面正文和辅助文案最低 14px。使用像素令牌避免 14px 根字号缩小文字。
      fontSize: {
        xs: ["14px", "20px"],
        sm: ["14px", "20px"],
        base: ["14px", "22px"],
        lg: ["16px", "24px"],
        xl: ["20px", "28px"],
        "2xl": ["24px", "32px"],
      },
    },
  },
};
