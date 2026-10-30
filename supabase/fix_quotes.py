with open(r'E:\Projects\02-Web开发\sanxiaxiang-platform\supabase\apply_all_20261029.sql', 'r', encoding='utf-8') as f:
    content = f.read()

# 把反引号替换回 $$
content = content.replace('do `', 'do $$')
content = content.replace('end `;', 'end $$;')
content = content.replace('as `', 'as $$')

# 统计一下
print(f'do $$ count: {content.count("do $$")}')
print(f'end $$; count: {content.count("end $$;")}')
print(f'as $$ count: {content.count("as $$")}')

with open(r'E:\Projects\02-Web开发\sanxiaxiang-platform\supabase\apply_all_20261029.sql', 'w', encoding='utf-8') as f:
    f.write(content)

print('Done')
