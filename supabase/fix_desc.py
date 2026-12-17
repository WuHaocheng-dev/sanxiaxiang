with open(r'E:\Projects\02-Web开发\sanxiaxiang-platform\supabase\schema.sql', 'r', encoding='utf-8') as f:
    content = f.read()

# 把 desc 列改成 description
content = content.replace('  desc          text check (char_length(desc) <= 500),', 
                          '  description  text check (char_length(description) <= 500),')

# 检查还有没有其他 desc 列
print(f'desc count after fix: {content.count("  desc ")}')

with open(r'E:\Projects\02-Web开发\sanxiaxiang-platform\supabase\schema.sql', 'w', encoding='utf-8') as f:
    f.write(content)

print('Done')
